package org.useorbit.app.widget

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WidgetGeometryTest {
    @Test
    fun `rows fit the content height and state the remainder`() {
        for ((height, expectedRows) in listOf(96f to 1, 192f to 3, 288f to 5)) {
            for (count in listOf(0, 1, expectedRows, expectedRows + 1, 20)) {
                val geometry = calculateWidgetGeometry(height, count)
                val hasRemainder = count > expectedRows && expectedRows >= 2
                val visible = if (hasRemainder) expectedRows - 1 else minOf(expectedRows, count)
                assertEquals(visible, geometry.visibleRowCount)
                assertEquals(count - visible, geometry.remainderCount)
                assertEquals(hasRemainder, geometry.canStateRemainder)
                assertEquals(height - 48f, geometry.contentHeightDp)
                assertEquals(height, geometry.cardHeightDp)
                assertTrue((visible + if (hasRemainder) 1 else 0) * 48f <= geometry.contentHeightDp)
            }
        }
        assertEquals(1, calculateWidgetGeometry(110f, 5).visibleRowCount)
    }

    @Test
    fun `a narrow row hides its badges and a wide row keeps them`() {
        assertFalse(widgetRowShowsExtras(172f, 1f))
        assertTrue(widgetRowShowsExtras(360f, 1f))
        assertFalse(widgetRowShowsExtras(360f, 2f))
    }
}
