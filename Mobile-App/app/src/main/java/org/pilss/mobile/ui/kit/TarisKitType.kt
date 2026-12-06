package org.pilss.mobile.ui.kit

import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import org.pilss.mobile.ui.theme.PilssInterFontFamily
import org.pilss.mobile.ui.theme.TarisLoraFontFamily

/**
 * TARIS kit type scale — the RN `ui/tokens.ts` fragments, 1:1
 * (Stage 13B). Where these differ from the M3 scale (bodySm 14/20,
 * overline tracking 0.8, micro tracking 0.7), the kit wins on kit
 * components; M3 slots keep the theme scale.
 */
object TarisType {
    val display = TextStyle(
        fontFamily = TarisLoraFontFamily, fontWeight = FontWeight.Bold,
        fontSize = 40.sp, lineHeight = 46.sp, letterSpacing = (-0.6).sp
    )
    val h1 = TextStyle(
        fontFamily = TarisLoraFontFamily, fontWeight = FontWeight.SemiBold,
        fontSize = 30.sp, lineHeight = 36.sp, letterSpacing = (-0.3).sp
    )
    val h2 = TextStyle(
        fontFamily = TarisLoraFontFamily, fontWeight = FontWeight.SemiBold,
        fontSize = 24.sp, lineHeight = 30.sp, letterSpacing = (-0.2).sp
    )
    val h3 = TextStyle(
        fontFamily = TarisLoraFontFamily, fontWeight = FontWeight.SemiBold,
        fontSize = 21.sp, lineHeight = 27.sp
    )
    val title = TextStyle(
        fontFamily = TarisLoraFontFamily, fontWeight = FontWeight.SemiBold,
        fontSize = 18.sp, lineHeight = 24.sp
    )
    val subtitle = TextStyle(
        fontFamily = TarisLoraFontFamily, fontWeight = FontWeight.SemiBold,
        fontSize = 16.sp, lineHeight = 22.sp
    )
    val body = TextStyle(
        fontFamily = PilssInterFontFamily, fontWeight = FontWeight.Normal,
        fontSize = 16.sp, lineHeight = 24.sp
    )
    val bodySm = TextStyle(
        fontFamily = PilssInterFontFamily, fontWeight = FontWeight.Normal,
        fontSize = 14.sp, lineHeight = 20.sp
    )
    val bodySmSemi = TextStyle(
        fontFamily = PilssInterFontFamily, fontWeight = FontWeight.SemiBold,
        fontSize = 14.sp, lineHeight = 20.sp
    )
    val caption = TextStyle(
        fontFamily = PilssInterFontFamily, fontWeight = FontWeight.Normal,
        fontSize = 13.sp, lineHeight = 18.sp
    )
    val label = TextStyle(
        fontFamily = PilssInterFontFamily, fontWeight = FontWeight.SemiBold,
        fontSize = 14.sp, lineHeight = 20.sp, letterSpacing = 0.2.sp
    )
    val overline = TextStyle(
        fontFamily = PilssInterFontFamily, fontWeight = FontWeight.Medium,
        fontSize = 12.sp, lineHeight = 16.sp, letterSpacing = 0.8.sp
    )
    val micro = TextStyle(
        fontFamily = PilssInterFontFamily, fontWeight = FontWeight.Medium,
        fontSize = 11.sp, lineHeight = 14.sp, letterSpacing = 0.7.sp
    )
    val metric = TextStyle(
        fontFamily = FontFamily.Monospace, fontWeight = FontWeight.SemiBold,
        fontSize = 30.sp, lineHeight = 34.sp, letterSpacing = (-0.5).sp
    )
    val metricMd = TextStyle(
        fontFamily = FontFamily.Monospace, fontWeight = FontWeight.SemiBold,
        fontSize = 20.sp, lineHeight = 26.sp
    )
    val metricSm = TextStyle(
        fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Medium,
        fontSize = 13.sp, lineHeight = 18.sp
    )
}
