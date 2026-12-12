package org.useorbit.app.widget

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WidgetGeometryTest {
    @Test
    fun `rows fit the content height and state the remainder`() {
        calculateWidgetGeometry(96f, 20).let {
            assertEquals(Triple(1, 19, false), Triple(it.visibleRowCount, it.remainderCount, it.canStateRemainder))
        }
        calculateWidgetGeometry(192f, 3).let {
            assertEquals(Triple(3, 0, false), Triple(it.visibleRowCount, it.remainderCount, it.canStateRemainder))
        }
        calculateWidgetGeometry(192f, 4).let {
            assertEquals(Triple(2, 2, true), Triple(it.visibleRowCount, it.remainderCount, it.canStateRemainder))
        }
        calculateWidgetGeometry(288f, 5).let {
            assertEquals(Triple(5, 0, false), Triple(it.visibleRowCount, it.remainderCount, it.canStateRemainder))
        }
        calculateWidgetGeometry(288f, 6).let {
            assertEquals(Triple(4, 2, true), Triple(it.visibleRowCount, it.remainderCount, it.canStateRemainder))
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
