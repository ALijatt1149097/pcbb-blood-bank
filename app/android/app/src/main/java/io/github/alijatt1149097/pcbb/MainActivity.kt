package io.github.alijatt1149097.pcbb

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.net.http.SslError
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.StringRes
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.isVisible
import androidx.core.view.updatePadding
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.google.android.material.progressindicator.LinearProgressIndicator
import java.io.IOException
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import kotlin.math.roundToInt

/**
 * The one screen of the app.
 *
 * It shows the live PCBB website inside a WebView, which is a browser
 * without the browser's buttons. Everything a person does (sign in, register,
 * request blood) happens on the same pages and the same server as the
 * website, so the two can never disagree.
 *
 * What this file adds around those pages is what makes it an app:
 *   - a start-up screen and a clear screen for each thing that can go wrong
 *   - it finds the server's current address by itself (ServerLookup)
 *   - only PCBB is ever shown inside the app (LinkPolicy)
 *   - the Back button, pull down to refresh, saving a file, the share sheet
 *
 * The screen is always in one of three states, kept in [screen]:
 *   LOADING  the cover is up with a spinner, waiting for the first page
 *   PAGE     the cover is gone and PCBB is showing
 *   PROBLEM  the cover is up and explains what went wrong
 */
class MainActivity : AppCompatActivity() {

    private enum class Screen { LOADING, PAGE, PROBLEM }

    private val main = Handler(Looper.getMainLooper())

    /** One helper thread for slow work (the address lookup, writing a file). */
    private val background: ExecutorService = Executors.newSingleThreadExecutor()

    private lateinit var store: AddressStore

    /** The PCBB server this app is showing right now. */
    private lateinit var site: SiteAddress

    private lateinit var web: WebView
    private lateinit var refresh: SwipeRefreshLayout
    private lateinit var progress: LinearProgressIndicator
    private lateinit var cover: View
    private lateinit var coverTitle: TextView
    private lateinit var coverMessage: TextView
    private lateinit var coverSpinner: View
    private lateinit var coverAction: Button
    private lateinit var coverDetails: TextView

    /** False once the WebView has been destroyed. Nothing may touch it after that. */
    private var webAlive = false
    private var screen = Screen.LOADING
    private var problem: Problem? = null
    private var lookupRunning = false

    /** After a move to a new address, "Back" must not lead to the old one. */
    private var forgetHistoryOnArrival = false

    private var bridgeInstalled = false
    private var helperScript: ScriptHandler? = null
    private val helperSource: String by lazy {
        resources.openRawResource(R.raw.page_helpers).bufferedReader().use { it.readText() }
    }

    /** A file a page asked to save, kept while the person chooses where. */
    private var fileToSave: PageRequests.SaveFile? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    // ------------------------------------------------------------ Starting

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Draw behind the status bar. Whether its icons are dark or light is set in showLook.
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT),
        )
        setContentView(R.layout.activity_main)
        findViews()
        keepClearOfSystemBars()
        // Start in the look the phone is set to. The page says which look it shows once it is open.
        showLook(dark = phoneIsDark(resources.configuration))

        // The address this copy of the app was built with.
        val builtIn = SiteAddress.parse(BuildConfig.SITE_URL, BuildConfig.ALLOW_HTTP)
        if (builtIn == null) {
            showProblem(Problem.NO_ADDRESS)
            return
        }
        store = AddressStore(this, builtIn, BuildConfig.VERSION_CODE, BuildConfig.ALLOW_HTTP)
        site = store.current()

        setUpWeb()
        installPageHelpers()
        onBackPressedDispatcher.addCallback(this, goBackInPage)
        coverAction.setOnClickListener { retry() }
        refresh.setColorSchemeResources(R.color.brand)
        refresh.setOnRefreshListener { if (webAlive) web.reload() else refresh.isRefreshing = false }
        watchNetwork()

        // If Android closed the app in the background, go back to the page the person was on.
        val lastPage = savedInstanceState?.getString(STATE_URL)?.takeIf { belongsToSite(it) }
        open(lastPage ?: site.homeUrl)
        lookUpAddress()
    }

    private fun findViews() {
        web = findViewById(R.id.web)
        webAlive = true
        refresh = findViewById(R.id.refresh)
        progress = findViewById(R.id.progress)
        cover = findViewById(R.id.cover)
        coverTitle = findViewById(R.id.cover_title)
        coverMessage = findViewById(R.id.cover_message)
        coverSpinner = findViewById(R.id.cover_spinner)
        coverAction = findViewById(R.id.cover_action)
        coverDetails = findViewById(R.id.cover_details)
    }

    /**
     * Newer Android versions draw apps underneath the status bar, the camera
     * cut-out and the keyboard. This adds space on each side so that none of
     * them covers the page, and so the box being typed in stays above the keyboard.
     */
    private fun keepClearOfSystemBars() {
        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.root)) { view, insets ->
            val taken = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime(),
            )
            view.updatePadding(left = taken.left, top = taken.top, right = taken.right, bottom = taken.bottom)
            WindowInsetsCompat.CONSUMED
        }
    }

    // ------------------------------------------------- Light and dark

    private fun phoneIsDark(configuration: Configuration) =
        configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES

    /**
     * Puts everything around the page in the light or the dark look: the
     * background behind the status bar, the start-up and problem screens,
     * and the clock and battery icons (dark icons on light, light on dark).
     *
     * The page decides. A person can pick a look with the sun and moon
     * button on the site, and that may differ from the phone's own setting,
     * so the page tells the app which look it is showing (see pageAsked).
     */
    private fun showLook(dark: Boolean) {
        val surface = getColor(if (dark) R.color.surface_night else R.color.surface_day)
        val text = getColor(if (dark) R.color.text_night else R.color.text_day)
        val muted = getColor(if (dark) R.color.text_muted_night else R.color.text_muted_day)
        val root = findViewById<View>(R.id.root)
        root.setBackgroundColor(surface)
        cover.setBackgroundColor(surface)
        // What shows for a moment before a page has drawn itself.
        if (webAlive) web.setBackgroundColor(surface)
        refresh.setProgressBackgroundColorSchemeColor(surface)
        coverTitle.setTextColor(text)
        coverMessage.setTextColor(muted)
        coverDetails.setTextColor(muted)
        WindowCompat.getInsetsController(window, root).apply {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
    }

    /** Every setting of the built-in browser, chosen on purpose. */
    @SuppressLint("SetJavaScriptEnabled")
    private fun setUpWeb() {
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        web.settings.apply {
            // PCBB's screens are a JavaScript program (React), so scripts must run.
            // That is safe here because only PCBB's own pages are ever loaded.
            javaScriptEnabled = true
            domStorageEnabled = true
            // The pages may not read files on the phone.
            allowFileAccess = false
            allowContentAccess = false
            // An https page may not pull in anything over plain http.
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            safeBrowsingEnabled = true
            // A page may ask where the phone is (the live map). The person is asked first: see PagePermissions below.
            setGeolocationEnabled(true)
            setSupportMultipleWindows(false)
            javaScriptCanOpenWindowsAutomatically = false
            // Follow the page's own "fit the screen" instruction, as a phone browser does.
            useWideViewPort = true
            // People can pinch to zoom, and the text follows the phone's font size setting.
            setSupportZoom(true)
            builtInZoomControls = true
            displayZoomControls = false
            textZoom = (resources.configuration.fontScale * 100).roundToInt()
            // Lets the website know it is running inside the app, e.g. to hide a
            // button that cannot work here.
            userAgentString = "$userAgentString $USER_AGENT_MARK/${BuildConfig.VERSION_NAME}"
        }
        CookieManager.getInstance().apply {
            setAcceptCookie(true) // the sign-in is kept in a cookie, as on the website
            setAcceptThirdPartyCookies(web, false)
        }
        web.webViewClient = PageClient()
        web.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView, newProgress: Int) {
                progress.setProgressCompat(newProgress, true)
                progress.isVisible = newProgress < 100
            }

            /** A page wants the phone's location, for the live map of a request. */
            override fun onGeolocationPermissionsShowPrompt(origin: String?, callback: GeolocationPermissions.Callback) {
                if (!belongsToSite(origin)) {
                    callback.invoke(origin, false, false)
                    return
                }
                askAndroid(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)) { granted ->
                    // "false" at the end: do not remember the answer for ever inside the web engine.
                    callback.invoke(origin, granted, false)
                }
            }

            /** A page wants the camera, to scan the code on a donor card. Nothing else is ever granted. */
            override fun onPermissionRequest(request: PermissionRequest) {
                val wantsCamera = request.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)
                if (!wantsCamera || !belongsToSite(request.origin?.toString())) {
                    request.deny()
                    return
                }
                askAndroid(arrayOf(Manifest.permission.CAMERA)) { granted ->
                    if (granted) request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) else request.deny()
                }
            }
        }
        // A file sent by the server (not made by the page) cannot be saved yet. Say so.
        web.setDownloadListener { _, _, _, _, _ -> toast(R.string.cannot_download_here) }
    }

    // ------------------------------------------------- Loading and problems

    private fun open(url: String) {
        showLoading()
        web.loadUrl(url)
    }

    private fun showLoading() {
        screen = Screen.LOADING
        problem = null
        coverTitle.setText(R.string.opening)
        coverMessage.isVisible = false
        coverSpinner.isVisible = true
        coverAction.isVisible = false
        coverDetails.text = ""
        showCover()
        main.removeCallbacks(giveUpWaiting)
        main.postDelayed(giveUpWaiting, WAIT_FOR_ANSWER_MS)
    }

    /** A server that is switched off often gives no answer at all. Do not wait for ever. */
    private val giveUpWaiting = Runnable {
        if (screen == Screen.LOADING) {
            showProblem(if (isOnline()) Problem.UNREACHABLE else Problem.OFFLINE)
            if (webAlive) web.stopLoading()
        }
    }

    private fun showProblem(what: Problem, detail: String? = null) {
        // "Not secure" is the most exact thing we can say. Keep it on screen
        // even if a vaguer error for the same attempt arrives after it.
        if (screen == Screen.PROBLEM && problem == Problem.NOT_SECURE) return
        screen = Screen.PROBLEM
        problem = what
        main.removeCallbacks(giveUpWaiting)
        refresh.isRefreshing = false
        progress.isVisible = false

        coverTitle.setText(what.title)
        coverMessage.setText(what.message)
        coverMessage.isVisible = true
        coverSpinner.isVisible = false
        coverAction.isVisible = what.action != null
        what.action?.let { coverAction.setText(it) }
        coverDetails.text = listOfNotNull(
            getString(R.string.details_server, if (::site.isInitialized) site.displayName else BuildConfig.SITE_URL),
            getString(R.string.details_version, BuildConfig.VERSION_NAME, BuildConfig.VERSION_CODE),
            detail,
        ).joinToString("\n")
        showCover()

        // The server may have moved. Ask where it is now.
        if (what == Problem.UNREACHABLE || what == Problem.SERVER_ERROR || what == Problem.NOT_SECURE) lookUpAddress()
    }

    private fun showCover() {
        cover.isVisible = true
        // A screen reader should read the cover, not the page hidden behind it.
        refresh.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    }

    /** Called when a page has been drawn. Takes the cover away if we were waiting for it. */
    private fun pageArrived(url: String?) {
        if (screen != Screen.LOADING || !belongsToSite(url)) return
        screen = Screen.PAGE
        main.removeCallbacks(giveUpWaiting)
        if (forgetHistoryOnArrival) {
            forgetHistoryOnArrival = false
            web.clearHistory()
        }
        cover.isVisible = false
        refresh.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
    }

    private fun retry() {
        when (problem) {
            Problem.ENGINE_STOPPED -> {
                recreate()
                return
            }
            Problem.NO_ADDRESS, null -> return
            else -> Unit
        }
        val current = web.url
        showLoading()
        if (belongsToSite(current)) web.reload() else web.loadUrl(site.homeUrl)
        lookUpAddress()
    }

    private fun belongsToSite(url: String?): Boolean {
        val uri = Uri.parse(url ?: return false)
        return site.owns(uri.scheme, uri.host, uri.port)
    }

    // ------------------------------------------------ Finding the server

    /**
     * Asks, away from the main thread, where PCBB lives today. If the answer
     * is a new address it is remembered, and used at once unless a page is
     * already showing.
     */
    private fun lookUpAddress() {
        val lookupUrl = BuildConfig.LOOKUP_URL
        if (lookupUrl.isEmpty() || lookupRunning) return
        lookupRunning = true
        background.execute {
            val found = ServerLookup.fetch(lookupUrl, BuildConfig.ALLOW_HTTP)
            main.post {
                lookupRunning = false
                if (isDestroyed || found == null || found == site) return@post
                store.save(found)
                if (webAlive && screen != Screen.PAGE) moveTo(found)
            }
        }
    }

    private fun moveTo(address: SiteAddress) {
        site = address
        installPageHelpers()
        forgetHistoryOnArrival = true
        open(site.homeUrl)
    }

    private fun watchNetwork() {
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                // Back online: try again without making the person press the button.
                main.postDelayed({ if (screen == Screen.PROBLEM && problem == Problem.OFFLINE) retry() }, 1000)
            }
        }
        try {
            connectivity().registerDefaultNetworkCallback(callback)
            networkCallback = callback
        } catch (ignored: RuntimeException) {
            // Android refused the request. "Try again" still works by hand.
        }
    }

    private fun connectivity() = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

    private fun isOnline(): Boolean {
        val manager = connectivity()
        val network = manager.activeNetwork ?: return false
        return manager.getNetworkCapabilities(network)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
    }

    // ------------------------------------------- What happens in the pages

    private inner class PageClient : WebViewClient() {

        /** Every link the person follows passes through here first. */
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (!request.isForMainFrame) return false
            val url = request.url
            return when (LinkPolicy.decide(site, url.scheme, url.host, url.port)) {
                LinkAction.OPEN_IN_APP -> false
                LinkAction.OPEN_OUTSIDE -> {
                    openOutside(url)
                    true
                }
                LinkAction.BLOCK -> true
            }
        }

        /** The server has answered and the page is being put in place. */
        override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
            if (belongsToSite(url)) main.removeCallbacks(giveUpWaiting)
        }

        override fun onPageCommitVisible(view: WebView, url: String?) = pageArrived(url)

        override fun onPageFinished(view: WebView, url: String?) {
            refresh.isRefreshing = false
            // Older web engines cannot add the helpers before the page starts. Add them now.
            if (bridgeInstalled && helperScript == null && belongsToSite(url)) view.evaluateJavascript(helperSource, null)
            pageArrived(url)
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (!request.isForMainFrame || !site.owns(request.url.scheme, request.url.host, request.url.port)) return
            showProblem(Problem.fromLoadError(error.errorCode, isOnline()))
        }

        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
            if (!request.isForMainFrame || !site.owns(request.url.scheme, request.url.host, request.url.port)) return
            if (response.statusCode >= 500) showProblem(Problem.SERVER_ERROR, getString(R.string.details_http, response.statusCode))
        }

        /**
         * The server's certificate could not be checked: the proof that this
         * really is PCBB and that nobody is listening in. The app stops, and
         * there is deliberately no "continue anyway".
         */
        override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
            handler.cancel()
            showProblem(Problem.NOT_SECURE)
        }

        /**
         * The part of Android that draws web pages stopped, usually because
         * the phone ran short of memory. Without this the whole app would close.
         */
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            webAlive = false
            (web.parent as? ViewGroup)?.removeView(web)
            web.destroy()
            // Killed to free memory: simply start again. A real crash: say so, and let the person decide.
            if (detail.didCrash()) showProblem(Problem.ENGINE_STOPPED) else main.post { if (!isDestroyed) recreate() }
            return true
        }
    }

    /** Hands an address to the rest of the phone: the browser, the dialler, the mail app. */
    private fun openOutside(uri: Uri) {
        val intent = Intent(Intent.ACTION_VIEW, uri)
        if (uri.scheme == "http" || uri.scheme == "https") intent.addCategory(Intent.CATEGORY_BROWSABLE)
        try {
            startActivity(intent)
        } catch (ignored: ActivityNotFoundException) {
            toast(R.string.no_app_for_link)
        }
    }

    /**
     * Back goes to the previous PCBB page. On the first page it leaves the app, as usual.
     * The question "is there a page to go back to?" is asked at the moment Back is
     * pressed, because the site changes screens without loading a new page.
     */
    private val goBackInPage = object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() {
            if (webAlive && web.canGoBack()) {
                if (screen == Screen.PROBLEM) showLoading()
                web.goBack()
            } else {
                finish()
            }
        }
    }

    // --------------------------------------------- Location and camera

    /** What to do once the person has answered Android's permission question. */
    private var afterPermission: ((Boolean) -> Unit)? = null

    private val permissionDialog = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { answers ->
        val then = afterPermission
        afterPermission = null
        // For location, either "precise" or "approximate" is enough.
        then?.invoke(answers.values.any { it })
    }

    /**
     * Shows Android's own "Allow PCBB to ...?" question. Android remembers the
     * answer, so it is asked once. Only PCBB's own pages can get this far.
     */
    private fun askAndroid(permissions: Array<String>, then: (Boolean) -> Unit) {
        afterPermission?.invoke(false) // an earlier question that was never answered
        afterPermission = then
        permissionDialog.launch(permissions)
    }

    // ------------------------------------- Saving a file and sharing a link

    /**
     * Gives PCBB's pages two abilities a web page inside an app does not
     * have: saving a file they made, and opening the share sheet. It also
     * lets a page say whether it is showing its light or dark look. The pages
     * can only send a short message; what happens next is decided here and
     * in PageRequests. Only pages from the PCBB server can send one.
     */
    private fun installPageHelpers() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        helperScript?.remove()
        helperScript = null
        if (bridgeInstalled) WebViewCompat.removeWebMessageListener(web, BRIDGE_NAME)
        bridgeInstalled = false

        val onlyPcbb = setOf(site.origin)
        try {
            WebViewCompat.addWebMessageListener(web, BRIDGE_NAME, onlyPcbb) { _, message, sourceOrigin, isMainFrame, _ ->
                if (isMainFrame && site.owns(sourceOrigin.scheme, sourceOrigin.host, sourceOrigin.port)) pageAsked(message.data)
            }
            bridgeInstalled = true
            if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
                helperScript = WebViewCompat.addDocumentStartJavaScript(web, helperSource, onlyPcbb)
            }
        } catch (ignored: IllegalArgumentException) {
            // The web engine did not accept the address as a rule. The pages
            // then behave as in a browser tab, without these two extras.
        }
    }

    private fun pageAsked(message: String?) {
        when (val request = PageRequests.parse(message)) {
            is PageRequests.SaveFile -> askWhereToSave(request)
            is PageRequests.Share -> share(request)
            is PageRequests.Look -> showLook(request.dark)
        }
    }

    /** Opens Android's own "save as" screen. The person picks the place; the app needs no storage permission. */
    private fun askWhereToSave(file: PageRequests.SaveFile) {
        fileToSave = file
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(file.mime)
            .putExtra(Intent.EXTRA_TITLE, file.name)
        try {
            saveDialog.launch(intent)
        } catch (ignored: ActivityNotFoundException) {
            fileToSave = null
            toast(R.string.file_not_saved)
        }
    }

    private val saveDialog = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val file = fileToSave
        fileToSave = null
        val target = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || file == null || target == null) return@registerForActivityResult
        background.execute {
            val saved = try {
                contentResolver.openOutputStream(target)?.use { it.write(file.bytes) } != null
            } catch (ignored: IOException) {
                false
            } catch (ignored: SecurityException) {
                false
            }
            main.post { if (!isDestroyed) toast(if (saved) R.string.file_saved else R.string.file_not_saved) }
        }
    }

    private fun share(what: PageRequests.Share) {
        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, what.text)
        if (what.title.isNotEmpty()) send.putExtra(Intent.EXTRA_SUBJECT, what.title).putExtra(Intent.EXTRA_TITLE, what.title)
        startActivity(Intent.createChooser(send, null))
    }

    private fun toast(@StringRes text: Int) = Toast.makeText(this, text, Toast.LENGTH_LONG).show()

    // ------------------------------------------- Android calling the app

    override fun onResume() {
        super.onResume()
        if (webAlive) web.onResume()
    }

    override fun onPause() {
        if (webAlive) web.onPause()
        // Write the sign-in cookie to storage now, in case Android closes the app later.
        CookieManager.getInstance().flush()
        super.onPause()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        if (webAlive && screen == Screen.PAGE) web.url?.let { outState.putString(STATE_URL, it) }
    }

    /** The screen was turned or the font size changed. The page stays as it is: nothing typed is lost. */
    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        if (webAlive) web.settings.textZoom = (newConfig.fontScale * 100).roundToInt()
        // The phone may have switched between light and dark. A page that is
        // showing follows by itself and reports its look. With no page on
        // screen (starting up, or a problem), follow the phone here.
        if (screen != Screen.PAGE) showLook(dark = phoneIsDark(newConfig))
    }

    override fun onDestroy() {
        main.removeCallbacksAndMessages(null)
        networkCallback?.let { connectivity().unregisterNetworkCallback(it) }
        background.shutdown()
        if (webAlive) {
            webAlive = false
            (web.parent as? ViewGroup)?.removeView(web)
            web.destroy()
        }
        super.onDestroy()
    }

    private companion object {
        const val STATE_URL = "url"

        /** The name PCBB's pages use to send a message to the app. */
        const val BRIDGE_NAME = "PCBBApp"

        /** Added to the browser name the app reports. The website looks for this word. */
        const val USER_AGENT_MARK = "PCBBAndroid"

        /** How long to wait for the server's first answer before saying it is not there. */
        const val WAIT_FOR_ANSWER_MS = 25_000L
    }
}
