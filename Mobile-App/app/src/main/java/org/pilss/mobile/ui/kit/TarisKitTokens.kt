package org.pilss.mobile.ui.kit

/** Semantic tones for kit tiles/badges (RN soft-tint system). */
enum class TarisTone { PRIMARY, ONLINE, CONNECTING, OFFLINE, STALE, MUTED }

/** Kit button variants (RN UIButton). */
enum class TarisButtonVariant { SOLID, SOFT, OUTLINE, GHOST, ERROR_SOFT }

/** Kit button sizes (RN UIButton sm/md/lg). */
enum class TarisButtonSize { SM, MD, LG }

/** Pure kit metrics — unit-tested without a device. */
object TarisKitTokens {

    data class ButtonMetrics(
        val heightDp: Float,
        val radiusDp: Float,
        val paddingHDp: Float,
        val gapDp: Float,
        val iconDp: Float,
        val fontSizeSp: Float
    )

    fun buttonMetrics(size: TarisButtonSize): ButtonMetrics = when (size) {
        TarisButtonSize.SM -> ButtonMetrics(40f, 12f, 16f, 6f, 16f, 14f)
        TarisButtonSize.MD -> ButtonMetrics(52f, 16f, 24f, 8f, 20f, 14f)
        TarisButtonSize.LG -> ButtonMetrics(58f, 16f, 28f, 8f, 22f, 16f)
    }

    data class ChipMetrics(
        val heightDp: Float = 36f,
        val radiusDp: Float = 12f,
        val paddingHDp: Float = 14f,
        val gapDp: Float = 6f,
        val iconDp: Float = 15f,
        val fontSizeSp: Float = 13f
    )

    val chip = ChipMetrics()

    /** Soft-tint alpha for status tones: 0.12 light / 0.16 dark. */
    fun softAlpha(dark: Boolean): Float = if (dark) 0.16f else 0.12f

    /** Primary-soft alpha: 0.10 light / 0.16 dark. */
    fun primarySoftAlpha(dark: Boolean): Float = if (dark) 0.16f else 0.10f

    /** Press scale for glow-pressable surfaces (RN scaleTo 0.97). */
    const val pressScale = 0.97f

    /** Touch bloom diameter (dp) and its two animation budgets (ms). */
    const val bloomDiameterDp = 190f
    const val bloomFadeMillis = 550
    const val bloomReleaseMillis = 220

    /** Toast stack shrink per depth index (RN: 0.04 per level). */
    fun toastScale(index: Int): Float = 1f - 0.04f * index.coerceAtLeast(0)

    /** Segmented indicator width fraction for [count] options. */
    fun segmentedFraction(count: Int): Float = if (count <= 0) 0f else 1f / count

    /** Screen content metrics shared by every tab (RN scroll container). */
    const val screenPaddingDp = 20f
    const val screenPaddingBottomDp = 40f
    const val contentMaxWidthDp = 600f
}
