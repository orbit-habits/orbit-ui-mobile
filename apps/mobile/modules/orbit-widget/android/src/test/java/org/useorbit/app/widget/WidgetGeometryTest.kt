package org.useorbit.app.widget

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WidgetGeometryTest {
    @Test
    fun `rows fit the content height and the footer states the rest`() {
        // A 4 by 1 card is a front and a footer: no list, and every habit is "more".
        calculateWidgetGeometry(96f, 20, chromeHeightDp = 108f, minRows = 2).let {
            assertEquals(Pair(0, 20), Pair(it.visibleRowCount, it.remainderCount))
        }
        // One whole row is not a list when a habit stands in front.
        calculateWidgetGeometry(192f, 4, chromeHeightDp = 120f, minRows = 2).let {
            assertEquals(Pair(0, 4), Pair(it.visibleRowCount, it.remainderCount))
        }
        calculateWidgetGeometry(192f, 4, chromeHeightDp = 120f, minRows = 1).let {
            assertEquals(Pair(1, 3), Pair(it.visibleRowCount, it.remainderCount))
        }
        calculateWidgetGeometry(288f, 3, chromeHeightDp = 120f, minRows = 2).let {
            assertEquals(Pair(3, 0), Pair(it.visibleRowCount, it.remainderCount))
        }
        calculateWidgetGeometry(288f, 6, chromeHeightDp = 120f, minRows = 2).let {
            assertEquals(Triple(3, 3, 168f), Triple(it.visibleRowCount, it.remainderCount, it.contentHeightDp))
            assertEquals(288f, it.cardHeightDp)
        }
    }

    @Test
    fun `one plan gives the front, the footer and the rows of each card`() {
        assertEquals(36f, widgetFooterHeightDp(96f))
        assertEquals(48f, widgetFooterHeightDp(192f))
        assertEquals(60f, widgetFrontHeightDp(96f, 36f))
        assertEquals(72f, widgetFrontHeightDp(288f, 48f))
        planWidget(288f, false, "habit", 6).let {
            assertEquals(Triple(72f, 48f, true), Triple(it.frontDp, it.footerDp, it.footerShown))
            assertEquals(Pair(3, 3), Pair(it.geometry.visibleRowCount, it.geometry.remainderCount))
        }
        // The small card gives all its room to the front, and the done and signed out cards are only a front.
        planWidget(192f, true, "habit", 6).let {
            assertEquals(144f, it.frontDp)
            assertEquals(0, it.geometry.visibleRowCount)
        }
        for (state in listOf("done", "out")) {
            planWidget(288f, false, state, 6).let {
                assertFalse(it.footerShown)
                assertEquals(0, it.geometry.visibleRowCount)
            }
        }
        planWidget(192f, false, "none", 1).let { assertEquals(1, it.geometry.visibleRowCount) }
    }

    @Test
    fun `a narrow row hides its badges and a wide row keeps them`() {
        assertFalse(widgetRowShowsExtras(172f, 1f))
        assertTrue(widgetRowShowsExtras(360f, 1f))
        assertFalse(widgetRowShowsExtras(360f, 2f))
    }
}
