package io.github.alijatt1149097.pcbb

import androidx.annotation.StringRes

/**
 * The reasons the app can fail to show PCBB. Each has its own words, so the
 * screen can say what happened and what to do, instead of "error".
 */
enum class Problem(@StringRes val title: Int, @StringRes val message: Int, @StringRes val action: Int?) {
    /** The phone has no internet connection. */
    OFFLINE(R.string.problem_offline_title, R.string.problem_offline_message, R.string.try_again),

    /** The phone is online, but the PCBB server does not answer. */
    UNREACHABLE(R.string.problem_unreachable_title, R.string.problem_unreachable_message, R.string.try_again),

    /** The server answered, with an error of its own. */
    SERVER_ERROR(R.string.problem_server_title, R.string.problem_server_message, R.string.try_again),

    /** The server could not prove it is the real one, so nothing was sent to it. */
    NOT_SECURE(R.string.problem_secure_title, R.string.problem_secure_message, R.string.try_again),

    /** The part of the phone that draws web pages stopped. */
    ENGINE_STOPPED(R.string.problem_engine_title, R.string.problem_engine_message, R.string.open_again),

    /** This copy of the app was built with an address it cannot use. */
    NO_ADDRESS(R.string.problem_address_title, R.string.problem_address_message, null);

    companion object {
        // The numbers WebView reports. Written out here so this file needs
        // nothing from Android and its test runs on the build computer.
        private const val ERROR_FAILED_SSL_HANDSHAKE = -11

        /** Turns a WebView error number into one of the reasons above. */
        fun fromLoadError(errorCode: Int, online: Boolean): Problem = when {
            errorCode == ERROR_FAILED_SSL_HANDSHAKE -> NOT_SECURE
            !online -> OFFLINE
            else -> UNREACHABLE
        }
    }
}
