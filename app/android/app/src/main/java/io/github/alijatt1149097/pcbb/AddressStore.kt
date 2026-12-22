package io.github.alijatt1149097.pcbb

import android.content.Context

/**
 * Remembers the last server address the app looked up, in the app's own
 * private storage. The decision about whether to trust that memory is in
 * SiteAddress.choose, where it can be tested without a phone.
 */
class AddressStore(
    context: Context,
    private val builtIn: SiteAddress,
    private val appVersion: Int,
    private val allowHttp: Boolean,
) {
    private val prefs = context.getSharedPreferences("server", Context.MODE_PRIVATE)

    fun current(): SiteAddress =
        SiteAddress.choose(prefs.getString(KEY_ADDRESS, null), prefs.getInt(KEY_SAVED_BY, -1), appVersion, builtIn, allowHttp)

    fun save(address: SiteAddress) {
        prefs.edit().putString(KEY_ADDRESS, address.origin).putInt(KEY_SAVED_BY, appVersion).apply()
    }

    private companion object {
        const val KEY_ADDRESS = "address"
        const val KEY_SAVED_BY = "saved_by_version"
    }
}
