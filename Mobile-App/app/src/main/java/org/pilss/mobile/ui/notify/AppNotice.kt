package org.pilss.mobile.ui.notify

/**
 * User-facing notification model. Notices are fixed, pre-approved copy —
 * never raw backend text, never secrets. Only meaningful user-facing
 * events produce notices (login, pairing, connectivity transitions,
 * revocation); routine state churn stays silent.
 */
enum class NoticeSeverity { SUCCESS, ERROR, WARNING, INFO }

enum class NoticeCategory(val label: String) {
    LOGIN_SECURITY("Login & Security"),
    CONNECTION("Connection"),
    TRAINING("Training / Session"),
    SYSTEM("System")
}

data class AppNotice(
    val id: Long,
    val severity: NoticeSeverity,
    val title: String,
    val message: String,
    val category: NoticeCategory,
    /** Also fan out to the Android system tray (reserved for revocation
     *  and connectivity transitions — routine successes stay in-app). */
    val system: Boolean = false
)
