package org.useorbit.app.widget

import kotlin.math.floor

internal data class WidgetGeometry(
    val visibleRowCount: Int,
    val remainderCount: Int,
    val contentHeightDp: Float,
    val cardHeightDp: Float
)

internal const val WIDGET_ROW_HEIGHT_DP = 50f
internal const val WIDGET_FRONT_HEIGHT_DP = 72f
internal const val WIDGET_FRONT_MIN_HEIGHT_DP = 56f

/**
 * The card is a front, a list and a footer. `chromeHeightDp` is the front and the footer together. The list shows only the rows
 * that fit whole. With a habit in front, one row is not a list, so the footer states it in "N more". With no habit in front the
 * list keeps its one row.
 */
internal fun calculateWidgetGeometry(
    heightDp: Float,
    totalRows: Int,
    chromeHeightDp: Float,
    rowHeightDp: Float = WIDGET_ROW_HEIGHT_DP,
    minRows: Int = 1
): WidgetGeometry {
    val contentHeight = maxOf(0f, heightDp - chromeHeightDp)
    val fit = floor(contentHeight / rowHeightDp).toInt()
    val visibleRowCount = if (fit >= minRows) minOf(fit, totalRows) else 0
    return WidgetGeometry(
        visibleRowCount, totalRows - visibleRowCount,
        contentHeight, chromeHeightDp + contentHeight
    )
}

/** The footer holds one line, the count, the rest and the refresh. A short widget gives the refresh less height. */
internal fun widgetFooterHeightDp(heightDp: Float): Float = if (heightDp < 144f) 36f else 48f

/** The front takes 72 dp, and gives up room to the footer on a short widget but never goes below 56 dp. */
internal fun widgetFrontHeightDp(heightDp: Float, footerDp: Float): Float =
    (heightDp - footerDp).coerceIn(WIDGET_FRONT_MIN_HEIGHT_DP, WIDGET_FRONT_HEIGHT_DP)

internal data class WidgetLayoutPlan(
    val frontDp: Float,
    val footerDp: Float,
    val footerShown: Boolean,
    val geometry: WidgetGeometry
)

/**
 * One plan for the provider and the list service, so that the rows that the service builds are the rows that the card has room for.
 * `frontState` is "none", "habit", "done" or "out". A card that is only a front (done, out) has no footer and no list. A small
 * card (`stacked`) gives all its room to the front.
 */
internal fun planWidget(heightDp: Float, stacked: Boolean, frontState: String, rowCount: Int): WidgetLayoutPlan {
    val footer = widgetFooterHeightDp(heightDp)
    val lone = frontState == "out" || (frontState == "done" && !stacked)
    val front = when {
        frontState == "none" -> 0f
        lone -> if (stacked) maxOf(WIDGET_FRONT_HEIGHT_DP, heightDp) else WIDGET_FRONT_HEIGHT_DP
        stacked -> maxOf(WIDGET_FRONT_MIN_HEIGHT_DP, heightDp - footer)
        else -> widgetFrontHeightDp(heightDp, footer)
    }
    val chrome = front + if (lone) 0f else footer
    val rows = if (frontState == "done" || frontState == "out") 0 else rowCount
    val minRows = if (frontState == "habit") 2 else 1
    return WidgetLayoutPlan(front, footer, !lone, calculateWidgetGeometry(heightDp, rows, chrome, minRows = minRows))
}

// A child row keeps 84 dp for its insets, mark and gaps. The other 196 dp hold text, so they grow
// with the font: the start of the name, the checklist badge and the deeper count.
internal fun widgetRowShowsExtras(rowWidthDp: Float, fontScale: Float): Boolean =
    rowWidthDp >= 84f + 196f * maxOf(1f, fontScale)
