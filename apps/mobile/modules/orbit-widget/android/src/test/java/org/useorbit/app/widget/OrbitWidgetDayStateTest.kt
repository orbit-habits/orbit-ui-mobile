package org.useorbit.app.widget

import org.junit.Assert.assertEquals
import org.junit.Test
import java.util.Locale

class OrbitWidgetDayStateTest {
    @Test
    fun `keeps the saved habits only on their own day in the zone of the phone`() {
        val zone = java.util.TimeZone.getTimeZone("America/Sao_Paulo")
        val evening = java.time.Instant.parse("2026-03-10T02:30:00Z").toEpochMilli()
        assertEquals(true, isSameWidgetDay(evening, evening + 20 * 60_000L, zone))
        assertEquals(false, isSameWidgetDay(evening, evening + 40 * 60_000L, zone))
        assertEquals(false, isSameWidgetDay(0L, evening, zone))
    }

    @Test
    fun `formats the profile clock while keeping the legacy widget default`() {
        assertEquals("09:05", formatWidgetTime("09:05:00", true, Locale.ENGLISH))
        assertEquals("09:05", formatWidgetTime("09:05:00", null, Locale.ENGLISH))
        assertEquals("9:05 AM", formatWidgetTime("09:05:00", false, Locale.ENGLISH))
    }

    @Test
    fun `selects empty copy from the payload reason with the completed case as fallback`() {
        assertEquals(WidgetString.ALL_CLEAR, emptyWidgetString("all-done"))
        assertEquals(WidgetString.NOTHING_SCHEDULED, emptyWidgetString("nothing-scheduled"))
        assertEquals(WidgetString.ALL_CLEAR, emptyWidgetString(null))
        assertEquals(WidgetString.ALL_CLEAR, emptyWidgetString("unrecognised"))
    }

    @Test
    fun `all sizes share a footer with the count, what the list leaves out, the streak and the refresh`() {
        val views = listOf("widget_layout", "widget_header", "widget_body").flatMap { layout ->
            val document = javax.xml.parsers.DocumentBuilderFactory.newInstance()
                .newDocumentBuilder().parse(java.io.File("src/main/res/layout/$layout.xml"))
            val elements = document.getElementsByTagName("*")
            (0 until elements.length).map { elements.item(it) as org.w3c.dom.Element }
        }.associateBy { it.getAttribute("android:id") }
        val count = views.getValue("@+id/widget_subtitle")
        val more = views.getValue("@+id/widget_more")
        val streak = views.getValue("@+id/widget_streak_group")
        assertEquals(count.parentNode, more.parentNode)
        assertEquals(views.getValue("@+id/widget_header_right"), streak.parentNode)
        assertEquals(false, views.containsKey("@+id/widget_remainder"))
        for (child in listOf("widget_list", "widget_empty", "widget_loading")) {
            for (edge in listOf("android:layout_alignTop", "android:layout_alignBottom")) {
                assertEquals("@id/widget_content_height", views.getValue("@+id/$child").getAttribute(edge))
            }
        }
        assertEquals("visible", views.getValue("@+id/widget_content").getAttribute("android:visibility"))
        assertEquals("visible", views.getValue("@+id/widget_loading").getAttribute("android:visibility"))
    }

    @Test
    fun `the footer and the rows reserve the same space at larger font scales`() {
        for (height in listOf(96f, 143f, 144f, 192f, 288f)) {
            val footer = widgetFooterHeightDp(height)
            check(footer == if (height < 144f) 36f else 48f)
            for (count in listOf(0, 1, 3, 20)) {
                val plan = planWidget(height, false, "habit", count)
                val geometry = plan.geometry
                check(geometry.visibleRowCount * WIDGET_ROW_HEIGHT_DP <= geometry.contentHeightDp)
                check(geometry.cardHeightDp == maxOf(height, plan.frontDp + footer))
                check(geometry.visibleRowCount + geometry.remainderCount == count)
            }
        }
    }

    @Test
    fun `every supported height fits complete rows and keeps a body before sync`() {
        for (height in 96..400) {
            for (count in listOf(0, 1, 5, 20)) {
                val geometry = planWidget(height.toFloat(), false, "none", count).geometry
                assertEquals(minOf(count, kotlin.math.floor((height - widgetFooterHeightDp(height.toFloat())) / WIDGET_ROW_HEIGHT_DP).toInt().coerceAtLeast(0)), geometry.visibleRowCount)
                assertEquals(count - geometry.visibleRowCount, geometry.remainderCount)
                assertEquals(true, geometry.visibleRowCount * WIDGET_ROW_HEIGHT_DP <= geometry.contentHeightDp)
                assertEquals(true, geometry.cardHeightDp >= height.toFloat())
            }
        }
    }

    @Test
    fun `bad parent keeps its non-bad child in header progress`() {
        val child = habit(id = "child", isCompleted = true, isBadHabit = false)
        val badChild = habit(id = "bad-child", isCompleted = true, isBadHabit = true)
        val parent = habit(
            id = "parent",
            isBadHabit = true,
            children = listOf(child, badChild)
        )
        val badLeaf = habit(id = "bad-leaf", isCompleted = true, isBadHabit = true)

        val dayState = prepareWidgetDay(listOf(parent, badLeaf), dayOffset = 0)

        assertEquals(1, dayState.totalCount)
        assertEquals(1, dayState.completedCount)
    }

    @Test
    fun `incomplete good parent with only bad children counts itself in header progress`() {
        val badChild = habit(id = "bad-child", isCompleted = true, isBadHabit = true)
        val parent = habit(id = "parent", children = listOf(badChild))

        val dayState = prepareWidgetDay(listOf(parent), dayOffset = 0)

        assertEquals(1, dayState.totalCount)
        assertEquals(0, dayState.completedCount)
    }

    @Test
    fun `completed good parent with only bad children counts itself in header progress`() {
        val badChild = habit(id = "bad-child", isCompleted = true, isBadHabit = true)
        val parent = habit(id = "parent", isCompleted = true, children = listOf(badChild))

        val dayState = prepareWidgetDay(listOf(parent), dayOffset = 0)

        assertEquals(1, dayState.totalCount)
        assertEquals(1, dayState.completedCount)
    }

    @Test
    fun `flattens the complete widget row vocabulary`() {
        val greatGrandchild = habit(id = "great-grandchild")
        val grandchild = habit(id = "grandchild", children = listOf(greatGrandchild))
        val child = habit(id = "child", children = listOf(grandchild))
        val parent = habit(
            id = "parent",
            dueTime = "09:00:00",
            checklistChecked = 1,
            checklistTotal = 3,
            children = listOf(child)
        )

        val dayState = prepareWidgetDay(listOf(parent), dayOffset = 0)
        val parentRow = dayState.habits[0]
        val childRow = dayState.habits[1]

        assertEquals("09:00:00", parentRow.dueTime)
        assertEquals(1, parentRow.checklistChecked)
        assertEquals(3, parentRow.checklistTotal)
        assertEquals(true, parentRow.hasChildren)
        assertEquals(0, parentRow.childrenDone)
        assertEquals(1, parentRow.childrenTotal)
        assertEquals(1, childRow.depth)
        assertEquals(2, childRow.deeperCount)
    }

    private fun habit(
        id: String,
        isCompleted: Boolean = false,
        isBadHabit: Boolean = false,
        dueTime: String? = null,
        checklistChecked: Int? = null,
        checklistTotal: Int? = null,
        children: List<ApiHabit> = emptyList()
    ) = ApiHabit(
        id = id,
        title = id,
        isCompleted = isCompleted,
        isOverdue = false,
        dueTime = dueTime,
        checklistChecked = checklistChecked,
        checklistTotal = checklistTotal,
        isBadHabit = isBadHabit,
        children = children
    )
}
