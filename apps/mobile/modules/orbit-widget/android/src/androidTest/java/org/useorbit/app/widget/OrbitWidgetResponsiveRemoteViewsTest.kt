package org.useorbit.app.widget

import android.appwidget.AppWidgetHost
import android.appwidget.AppWidgetHostView
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Rect
import android.util.SizeF
import android.view.ViewGroup
import android.os.Bundle
import android.util.Log
import android.view.View
import android.widget.RemoteViews
import android.widget.BaseAdapter
import android.widget.ListView
import android.widget.TextView
import com.google.gson.Gson
import kotlin.math.floor
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.filters.SdkSuppress
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class OrbitWidgetResponsiveRemoteViewsTest {
    private val context = ApplicationProvider.getApplicationContext<Context>()
    @Volatile
    private var updateLatch: CountDownLatch? = null
    private val appWidgetHost = object : AppWidgetHost(context, HOST_ID) {
        override fun onCreateView(context: Context, id: Int, provider: android.appwidget.AppWidgetProviderInfo) =
            object : AppWidgetHostView(context) {
                override fun updateAppWidget(views: RemoteViews?) {
                    super.updateAppWidget(views)
                    updateLatch?.countDown()
                }
            }
    }
    private val widgetService = ComponentName(context, OrbitWidgetService::class.java)
    private var previousServiceState: Int? = null
    private lateinit var hostView: AppWidgetHostView
    private var appWidgetId = AppWidgetManager.INVALID_APPWIDGET_ID

    @Before
    fun setUp() {
        // Header-only tests must not let the list factory fetch or replace fixture ownership (#1392).
        previousServiceState = context.packageManager.getComponentEnabledSetting(widgetService)
        context.packageManager.setComponentEnabledSetting(
            widgetService,
            PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
            PackageManager.DONT_KILL_APP
        )
        assertEquals(
            PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
            context.packageManager.getComponentEnabledSetting(widgetService)
        )
        val appWidgetManager = AppWidgetManager.getInstance(context)
        // The instrumentation APK declares this provider too, and it is the one to bind. Binding the
        // installed app's provider makes the host inflate app-package resources while the test builds
        // RemoteViews from its own package, and the host silently falls back to its error view.
        val providerInfo = appWidgetManager
            .installedProviders
            .first {
                it.provider.className == OrbitWidgetProvider::class.java.name &&
                    it.provider.packageName == context.packageName
            }
        appWidgetId = appWidgetHost.allocateAppWidgetId()

        // updateAppWidgetSize reaches the system service, which has no options Bundle for an
        // unbound id and throws. Binding needs BIND_APPWIDGET, which is signature level and only
        // the shell identity carries here.
        val uiAutomation = InstrumentationRegistry.getInstrumentation().uiAutomation
        uiAutomation.adoptShellPermissionIdentity()
        val bound = appWidgetManager.bindAppWidgetIdIfAllowed(appWidgetId, providerInfo.provider)
        assertTrue("could not bind an app widget id under the shell identity", bound)

        appWidgetHost.startListening()
        hostView = appWidgetHost.createView(context, appWidgetId, providerInfo)

        assertTrue(
            OrbitWidgetModule.getEncryptedPrefs(context).edit()
                .putString(AUTH_TOKEN_KEY, SIGNED_IN_TOKEN)
                .commit()
        )
        assertEquals(SIGNED_IN_TOKEN, OrbitWidgetModule.getToken(context))
        val session = OrbitWidgetModule.sessionKey(SIGNED_IN_TOKEN)
        val cacheEditor = context.getSharedPreferences("orbit_widget_cache", Context.MODE_PRIVATE)
            .edit()
            .clear()
            .putInt("habit_count", 7)
            .putInt("completed_count", 3)
            .putInt("user_streak", 12)
            .putInt("row_count", 5)
            .putString("lang", "en")
            .putLong("habits_updated_at", 1L)
            .putBoolean(OrbitWidgetProvider.CACHE_REFRESHING, false)
            .putBoolean(OrbitWidgetProvider.CACHE_LOADING_SKELETON, false)
        for (heightDp in setOf(
            OrbitWidgetProvider.FOUR_BY_ONE_HEIGHT_DP,
            OrbitWidgetProvider.FOUR_BY_TWO_HEIGHT_DP,
            OrbitWidgetProvider.FOUR_BY_THREE_HEIGHT_DP,
            OrbitWidgetProvider.TWO_BY_TWO_HEIGHT_DP
        )) {
            cacheEditor.putString(OrbitWidgetProvider.renderSessionKey(appWidgetId, heightDp), session)
        }
        assertTrue(cacheEditor.commit())
    }

    @After
    fun tearDown() {
        try {
            InstrumentationRegistry.getInstrumentation().uiAutomation.dropShellPermissionIdentity()
            OrbitWidgetModule.getEncryptedPrefs(context).edit()
                .remove(AUTH_TOKEN_KEY)
                .commit()
            context.getSharedPreferences("orbit_widget_cache", Context.MODE_PRIVATE)
                .edit()
                .clear()
                .commit()
            appWidgetHost.stopListening()
            if (appWidgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
                appWidgetHost.deleteAppWidgetId(appWidgetId)
            }
        } finally {
            previousServiceState?.let { state ->
                context.packageManager.setComponentEnabledSetting(
                    widgetService, state, PackageManager.DONT_KILL_APP
                )
                assertEquals(state, context.packageManager.getComponentEnabledSetting(widgetService))
            }
        }
    }

    /**
     * The host reads its own width as laid out pixels divided by the display density, so the only
     * widths that can occur are pixel derived. The transition is sampled at the last pixel that
     * still measures at or below the breakpoint and at the first pixel above it, because
     * RemoteViews.findBestFitLayout takes the nearest fitting key rather than the largest one.
     */
    @Test
    @SdkSuppress(minSdkVersion = 31)
    fun hostSelectsCompactAndExpandedHeaderVariants() {
        val density = context.resources.displayMetrics.density
        val views = OrbitWidgetProvider.buildWidgetRemoteViews(
            context,
            appWidgetId,
            (WIDE_WIDTH_DP * density).toInt(),
            (TALL_HEIGHT_DP * density).toInt(),
            signedOut = false
        )
        val breakpointPx = floor(OrbitWidgetProvider.STREAK_UNIT_BREAKPOINT_DP * density).toInt()

        assertHeaderAtContentSize(views, WIDE_WIDTH_DP, SHORT_HEIGHT_DP, View.VISIBLE)
        assertHeaderAtContentSize(views, WIDE_WIDTH_DP, DEFAULT_HEIGHT_DP, View.VISIBLE)
        assertHeaderAtContentSize(views, WIDE_WIDTH_DP, TALL_HEIGHT_DP, View.VISIBLE)
        assertHeaderAtContentSize(views, COMPACT_WIDTH_DP, DEFAULT_HEIGHT_DP, View.GONE)
        assertHeaderAtContentSize(views, EXPANDED_WIDTH_DP, DEFAULT_HEIGHT_DP, View.VISIBLE)
        assertHeaderAtContentSize(views, breakpointPx / density, DEFAULT_HEIGHT_DP, View.GONE)
        assertHeaderAtContentSize(views, (breakpointPx + 1) / density, DEFAULT_HEIGHT_DP, View.VISIBLE)
    }

    @Test
    fun signedOutReapplicationReplacesThePreviousProgressDescription() {
        val preferences = context.getSharedPreferences("orbit_widget_cache", Context.MODE_PRIVATE)
        for (language in listOf("en", "pt-BR")) {
            preferences.edit().putString("lang", language).commit()
            val signInInstruction = OrbitWidgetFactory.tr(context, language, WidgetString.SIGN_IN)
            for (fallback in listOf(false, true)) {
                InstrumentationRegistry.getInstrumentation().runOnMainSync {
                    val density = context.resources.displayMetrics.density
                    val widthPx = (WIDE_WIDTH_DP * density).toInt()
                    val heightPx = (DEFAULT_HEIGHT_DP * density).toInt()
                    val signedIn = OrbitWidgetProvider.buildWidgetRemoteViews(
                        context, appWidgetId, widthPx, heightPx, signedOut = false
                    )
                    val viewTree = signedIn.apply(context, hostView)
                    val subtitle = viewTree.findViewById<TextView>(R.id.widget_subtitle)
                    val progressDescription = "3 ${OrbitWidgetFactory.tr(context, language, WidgetString.OF)} " +
                        "7 ${OrbitWidgetFactory.tr(context, language, WidgetString.COMPLETED)}"
                    assertEquals(progressDescription, subtitle.contentDescription.toString())

                    val signedOut = if (fallback) {
                        RemoteViews(context.packageName, R.layout.widget_layout).also {
                            OrbitWidgetProvider.applySignedOutCard(context, it)
                        }
                    } else {
                        OrbitWidgetProvider.buildWidgetRemoteViews(
                            context, appWidgetId, widthPx, heightPx, signedOut = true
                        )
                    }
                    signedOut.reapply(context, viewTree)

                    assertTrue(subtitle === viewTree.findViewById<TextView>(R.id.widget_subtitle))
                    assertEquals(signInInstruction, subtitle.text.toString())
                    assertEquals(signInInstruction, subtitle.contentDescription.toString())
                    val freshSubtitle = signedOut.apply(context, hostView)
                        .findViewById<TextView>(R.id.widget_subtitle)
                    assertEquals(signInInstruction, freshSubtitle.contentDescription.toString())
                    assertEquals(View.GONE, viewTree.findViewById<View>(R.id.widget_header_right).visibility)
                    val signedInAgain = if (fallback) {
                        signedOut.also { OrbitWidgetProvider.showRefresh(it) }
                    } else {
                        OrbitWidgetProvider.buildWidgetRemoteViews(
                            context, appWidgetId, widthPx, heightPx, signedOut = false
                        )
                    }
                    signedInAgain.reapply(context, viewTree)
                    assertEquals(View.VISIBLE, viewTree.findViewById<View>(R.id.widget_header_right).visibility)
                    assertEquals(View.VISIBLE, viewTree.findViewById<View>(R.id.widget_refresh).visibility)
                }
            }
        }
    }

    @Test
    fun fourByOneKeepsCardInsetAndRefreshTarget() = assertSpacing(336f, 96f, 0f)

    @Test
    fun fourByTwoKeepsCardInsetAndRefreshTarget() = assertSpacing(336f, 192f, 0f)

    @Test
    fun fourByThreeKeepsCardInsetAndRefreshTarget() = assertSpacing(336f, 288f, 0f)

    @Test
    fun twoByTwoStepsInsetAndKeepsRefreshTarget() = assertSpacing(160f, 192f, 0f)

    @Test
    fun shortWidthsKeepTheCompleteDayCountAndStreak() {
        assertSpacing(200f, 96f, 0f)
        assertSpacing(201f, 96f, 0f)
        assertSpacing(250f, 96f, 0f)
    }

    @Test
    fun tallWidthsKeepTheCompleteDayCountAndStreak() {
        for (width in listOf(201f, 202f, 208f, 216f, 224f, 250f)) {
            assertSpacing(width, 192f, 0f)
        }
    }

    @Test
    fun minimumWidthKeepsTomorrowAndMultiDigitStreakAtLargerFontScales() {
        for (fontScale in listOf(1.3f, 1.5f, 2f)) {
            assertSpacing(160f, 192f, 0f, fontScale)
        }
    }

    @Test
    @SdkSuppress(maxSdkVersion = 30)
    fun legacyTallResizesExposeEveryAllocatedRowAndTheFooterStatesTheRemainder() {
        val preferences = context.getSharedPreferences("orbit_widget_cache", Context.MODE_PRIVATE)
        for ((widthDp, heightDp, habitCount) in listOf(Triple(160f, 288f, 8), Triple(336f, 384f, 12))) {
            val habits = (1..habitCount).map {
                ApiHabit("habit-$it", "Habit $it", false, false, null, null, null, false, null)
            }
            val response = HabitWidgetResponse(if (name == "tomorrow") 1 else 0, "en", true, 12, habits)
            assertTrue(preferences.edit()
                .putString("habits_json", Gson().toJson(response))
                .putString("habits_session", OrbitWidgetModule.sessionKey(SIGNED_IN_TOKEN))
                .putLong("habits_updated_at", System.currentTimeMillis()).commit())
            val factory = OrbitWidgetFactory(context, appWidgetId, heightDp, widthDp)
            factory.onDataSetChanged()
            // The first open habit stands in front, so the list holds the others. A card of 200 dp or less is a small card with no list.
            val stacked = widthDp <= OrbitWidgetProvider.STREAK_UNIT_BREAKPOINT_DP && heightDp >= OrbitWidgetProvider.TWO_BY_TWO_HEIGHT_DP
            val plan = planWidget(heightDp, stacked, "habit", prepareWidgetDay(habits, 0).habits.size - 1)
            val geometry = plan.geometry
            assertEquals(geometry.visibleRowCount, factory.count)
            InstrumentationRegistry.getInstrumentation().runOnMainSync {
                val density = context.resources.displayMetrics.density
                val views = OrbitWidgetProvider.buildWidgetRemoteViews(context, appWidgetId,
                    (widthDp * density).toInt(), (heightDp * density).toInt(), false)
                val tree = views.apply(context, hostView) as ViewGroup
                val list = tree.findViewById<ListView>(R.id.widget_list)
                list.adapter = object : BaseAdapter() {
                    override fun getCount() = factory.count
                    override fun getItem(position: Int) = position
                    override fun getItemId(position: Int) = position.toLong()
                    override fun getView(position: Int, convertView: View?, parent: ViewGroup): View =
                        factory.getViewAt(position).apply(context, parent)
                }
                tree.measure(View.MeasureSpec.makeMeasureSpec((widthDp * density).toInt(), View.MeasureSpec.EXACTLY),
                    View.MeasureSpec.makeMeasureSpec((heightDp * density).toInt(), View.MeasureSpec.AT_MOST))
                tree.layout(0, 0, tree.measuredWidth, tree.measuredHeight)
                val content = tree.findViewById<View>(R.id.widget_content)
                if (geometry.visibleRowCount > 0) {
                    assertEquals((geometry.contentHeightDp * density).toInt(), content.height)
                    assertEquals(content.height, list.height)
                    assertEquals(factory.count, list.childCount)
                } else {
                    assertEquals(View.GONE, content.visibility)
                }
                if (!stacked) {
                    assertEquals(OrbitWidgetFactory.tr(context, "en", WidgetString.MORE, geometry.remainderCount),
                        tree.findViewById<TextView>(R.id.widget_more).text.toString())
                }
                assertTrue(tree.height <= heightDp * density)
            }
            factory.onDestroy()
        }
    }

    @Test
    fun providerFirstUpdateWithoutPayloadShowsLoadingAtEverySize() {
        context.getSharedPreferences("orbit_widget_cache", Context.MODE_PRIVATE).edit().clear().commit()
        assertProviderUpdateAtEverySize { tree ->
            assertEquals(View.VISIBLE, tree.findViewById<View>(R.id.widget_loading).visibility)
            assertEquals(View.GONE, tree.findViewById<View>(R.id.widget_empty).visibility)
            assertEquals(View.GONE, tree.findViewById<View>(R.id.widget_list).visibility)
            assertEquals("", tree.findViewById<TextView>(R.id.widget_subtitle).text.toString())
            assertTrue(tree.findViewById<View>(R.id.widget_skeleton_1).height > 0)
        }
    }

    @Test
    fun providerFirstUpdateSignedOutShowsTheInstructionAtEverySize() {
        OrbitWidgetModule.getEncryptedPrefs(context).edit().remove(AUTH_TOKEN_KEY).commit()
        context.getSharedPreferences("orbit_widget_cache", Context.MODE_PRIVATE).edit().clear().commit()
        assertProviderUpdateAtEverySize { tree ->
            assertEquals(View.VISIBLE, tree.findViewById<View>(R.id.widget_front).visibility)
            assertEquals(View.GONE, tree.findViewById<View>(R.id.widget_empty).visibility)
            assertEquals(View.GONE, tree.findViewById<View>(R.id.widget_loading).visibility)
            assertEquals(View.GONE, tree.findViewById<View>(R.id.widget_header_right).visibility)
            assertTrue(tree.findViewById<TextView>(R.id.widget_front_title).text.isNotBlank())
        }
    }

    @Test
    fun providerFirstUpdateWithPayloadShowsRowsAtEverySize() {
        val habits = (1..7).map {
            ApiHabit("habit-$it", "Habit $it", false, false, "09:00", null, null, false, null)
        }
        val response = HabitWidgetResponse(0, "en", true, 12, habits)
        val preferences = context.getSharedPreferences("orbit_widget_cache", Context.MODE_PRIVATE)
        preferences.edit()
            .putString("habits_json", Gson().toJson(response))
            .putString("habits_session", OrbitWidgetModule.sessionKey(SIGNED_IN_TOKEN))
            .putLong("habits_updated_at", System.currentTimeMillis()).commit()
        for ((width, height) in SUPPORTED_SIZES) {
            val factory = OrbitWidgetFactory(context, appWidgetId, height, width)
            factory.onDataSetChanged()
            InstrumentationRegistry.getInstrumentation().runOnMainSync {
                val density = context.resources.displayMetrics.density
                val views = OrbitWidgetProvider.buildWidgetRemoteViews(
                    context, appWidgetId, (width * density).toInt(), (height * density).toInt(),
                    false, listOf(SizeF(width, height))
                )
                hostView.updateAppWidget(views)
                layoutHost((width * density).toInt(), (height * density).toInt())
                val list = hostView.findViewById<ListView>(R.id.widget_list)
                list.adapter = object : BaseAdapter() {
                    override fun getCount() = factory.count
                    override fun getItem(position: Int) = position
                    override fun getItemId(position: Int) = position.toLong()
                    override fun getView(position: Int, convertView: View?, parent: ViewGroup): View =
                        factory.getViewAt(position).apply(context, parent)
                }
                layoutHost((width * density).toInt(), (height * density).toInt())
                val stacked = width <= OrbitWidgetProvider.STREAK_UNIT_BREAKPOINT_DP && height >= OrbitWidgetProvider.TWO_BY_TWO_HEIGHT_DP
                val geometry = planWidget(height, stacked, "habit", habits.size - 1).geometry
                assertEquals(View.GONE, hostView.findViewById<View>(R.id.widget_loading).visibility)
                assertEquals(View.VISIBLE, hostView.findViewById<View>(R.id.widget_front).visibility)
                assertEquals("Habit 1", hostView.findViewById<TextView>(R.id.widget_front_title).text.toString())
                if (geometry.visibleRowCount == 0) {
                    assertEquals(View.GONE, list.visibility)
                    return@runOnMainSync
                }
                assertEquals(View.VISIBLE, list.visibility)
                assertEquals(geometry.visibleRowCount, list.childCount)
                assertEquals((50 * density).toInt(), list.getChildAt(0).height)
                val row = list.getChildAt(0)
                assertEquals(if (width <= 200f) View.GONE else View.VISIBLE,
                    row.findViewById<View>(R.id.item_time).visibility)
                assertEquals("Habit 2", row.findViewById<TextView>(R.id.item_title).text.toString())
            }
            factory.onDestroy()
        }
        assertProviderUpdateAtEverySize { tree ->
            assertEquals(View.VISIBLE, tree.findViewById<View>(R.id.widget_list).visibility)
            assertEquals(View.GONE, tree.findViewById<View>(R.id.widget_loading).visibility)
            assertEquals(View.GONE, tree.findViewById<View>(R.id.widget_empty).visibility)
        }
    }

    @Test
    fun providerUpdateWithAnEmptyPayloadShowsTheEmptyMessageAtEverySize() {
        val response = HabitWidgetResponse(0, "pt-BR", true, 0, emptyList(), "nothing-scheduled")
        val preferences = context.getSharedPreferences("orbit_widget_cache", Context.MODE_PRIVATE)
        preferences.edit()
            .putString("habits_json", Gson().toJson(response))
            .putString("habits_session", OrbitWidgetModule.sessionKey(SIGNED_IN_TOKEN))
            .putLong("habits_updated_at", System.currentTimeMillis()).commit()
        for ((width, height) in SUPPORTED_SIZES) {
            OrbitWidgetFactory(context, appWidgetId, height, width).onDataSetChanged()
        }
        assertProviderUpdateAtEverySize { tree ->
            assertEquals(View.VISIBLE, tree.findViewById<View>(R.id.widget_empty).visibility)
            assertEquals(View.GONE, tree.findViewById<View>(R.id.widget_loading).visibility)
            assertEquals(View.GONE, tree.findViewById<View>(R.id.widget_streak_group).visibility)
            assertEquals("Nada agendado", tree.findViewById<TextView>(R.id.widget_empty_text).text.toString())
        }
    }

    @Test
    fun narrowRowKeepsTheNameAndWideRowKeepsBothBadges() {
        val grandchild = ApiHabit("page", "Page", false, false, null, null, null, false, null)
        val child = ApiHabit("chapter", "Read one chapter", false, false, null, 0, 1, false, listOf(grandchild))
        val habits = listOf(ApiHabit("read", "Read 10 pages", false, false, null, 0, 1, false, listOf(child)))
        for (language in listOf("en", "pt-BR")) {
            assertTrue(context.getSharedPreferences("orbit_widget_cache", Context.MODE_PRIVATE).edit()
                .putString("habits_json", Gson().toJson(HabitWidgetResponse(0, language, true, 1, habits)))
                .putString("habits_session", OrbitWidgetModule.sessionKey(SIGNED_IN_TOKEN))
                .putLong("habits_updated_at", System.currentTimeMillis()).commit())
            for ((width, scale) in listOf(160f, 172f, 279f, 280f, 360f).flatMap { listOf(it to 1f, it to 2f) }) {
                val scaled = context.createConfigurationContext(
                    Configuration(context.resources.configuration).apply { fontScale = scale })
                val factory = OrbitWidgetFactory(scaled, appWidgetId, TALL_HEIGHT_DP, width)
                factory.onDataSetChanged()
                InstrumentationRegistry.getInstrumentation().runOnMainSync {
                    val density = context.resources.displayMetrics.density
                    for (position in 0..1) {
                        val row = factory.getViewAt(position).apply(scaled, hostView)
                        row.measure(View.MeasureSpec.makeMeasureSpec((width * density).toInt(), View.MeasureSpec.EXACTLY),
                            View.MeasureSpec.makeMeasureSpec((48 * density).toInt(), View.MeasureSpec.EXACTLY))
                        row.layout(0, 0, row.measuredWidth, row.measuredHeight)
                        val title = row.findViewById<TextView>(R.id.item_title)
                        val characters = if (title.layout.getEllipsisCount(0) > 0) {
                            title.layout.getEllipsisStart(0)
                        } else title.text.length
                        val badge = row.findViewById<View>(R.id.item_checklist_badge).visibility
                        val sample = "$language row $position at ${width.toInt()}dp, font $scale: $characters characters"
                        Log.i("OrbitRowMeasure", "$sample, badges ${badge == View.VISIBLE}")
                        assertTrue(sample, characters >= if (scale == 1f) 5 else 1)
                        val expected = mapOf(160f to View.GONE, 172f to View.GONE, 360f to View.VISIBLE)[width]
                        if (scale == 1f && expected != null) assertEquals(sample, expected, badge)
                        if (position == 0) {
                            assertEquals(sample, badge, row.findViewById<View>(R.id.item_children_badge).visibility)
                        }
                    }
                }
                factory.onDestroy()
            }
        }
    }

    private fun assertProviderUpdateAtEverySize(assertBody: (ViewGroup) -> Unit) {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val manager = AppWidgetManager.getInstance(context)
        for ((width, height) in SUPPORTED_SIZES) {
            instrumentation.runOnMainSync {
                hostView.updateAppWidgetSize(Bundle(), width.toInt(), height.toInt(), width.toInt(), height.toInt())
                layoutHost((width * context.resources.displayMetrics.density).toInt(),
                    (height * context.resources.displayMetrics.density).toInt())
            }
            instrumentation.waitForIdleSync()
            updateLatch = CountDownLatch(1)
            OrbitWidgetProvider().onUpdate(context, manager, intArrayOf(appWidgetId))
            assertTrue("provider did not publish its first update", updateLatch!!.await(5, TimeUnit.SECONDS))
            instrumentation.runOnMainSync {
                val density = context.resources.displayMetrics.density
                layoutHost((width * density).toInt(), (height * density).toInt())
                val root = hostView.findViewById<ViewGroup>(R.id.widget_root)
                val content = root.findViewById<View>(R.id.widget_content)
                assertEquals(View.VISIBLE, content.visibility)
                assertTrue(content.height >= (48 * density).toInt())
                val visible = Rect()
                assertTrue(content.getLocalVisibleRect(visible))
                assertTrue(visible.height() >= (48 * density).toInt())
                assertBody(root)
            }
            updateLatch = null
        }
    }

    private fun assertSpacing(widthDp: Float, heightDp: Float, insetDp: Float, textScale: Float = 1f) {
        val preferences = context.getSharedPreferences("orbit_widget_cache", Context.MODE_PRIVATE)
        for (nightMode in listOf(Configuration.UI_MODE_NIGHT_NO, Configuration.UI_MODE_NIGHT_YES)) {
            val configuration = Configuration(context.resources.configuration).apply {
                uiMode = (uiMode and Configuration.UI_MODE_NIGHT_MASK.inv()) or nightMode
                fontScale = textScale
            }
            val themedContext = context.createConfigurationContext(configuration)
            for (language in listOf("en", "pt-BR")) {
                for (streak in listOf(0, 1, 365)) {
                    preferences.edit().putString("lang", language).putInt("user_streak", streak).commit()
                    InstrumentationRegistry.getInstrumentation().runOnMainSync {
                        val manager = AppWidgetManager.getInstance(themedContext)
                        hostView = appWidgetHost.createView(themedContext, appWidgetId, manager.getAppWidgetInfo(appWidgetId))
                        val density = themedContext.resources.displayMetrics.density
                        val views = OrbitWidgetProvider.buildWidgetRemoteViews(
                            themedContext, appWidgetId, (widthDp * density).toInt(), (heightDp * density).toInt(),
                            false, listOf(SizeF(widthDp, heightDp))
                        )
                        hostView.updateAppWidgetSize(Bundle(), widthDp.toInt(), heightDp.toInt(), widthDp.toInt(), heightDp.toInt())
                        hostView.updateAppWidget(views)
                        layoutHost((widthDp * density).toInt(), (heightDp * density).toInt())
                        val root = hostView.findViewById<ViewGroup>(R.id.widget_root)
                        assertEquals(insetDp.toInt(), root.paddingLeft)
                        assertEquals(insetDp.toInt(), root.paddingTop)
                        val header = root.findViewById<View>(R.id.widget_header_container)
                        val content = root.findViewById<View>(R.id.widget_content)
                        val footerHeight = widgetFooterHeightDp(heightDp)
                        assertEquals((footerHeight * density).toInt(), header.height)
                        val geometry = planWidget(heightDp, false, "none", 5).geometry
                        assertEquals((geometry.contentHeightDp * density).toInt(), content.height)
                        assertTrue(header.height + content.height <= heightDp * density + 1f)
                        assertEquals(content.bottom, header.top)
                        assertEquals(View.VISIBLE, content.visibility)
                        val refresh = root.findViewById<View>(R.id.widget_refresh)
                        assertEquals((48 * density).toInt(), refresh.width)
                        assertEquals((footerHeight * density).toInt(), refresh.height)
                        assertEquals(if (streak == 0) View.GONE else View.VISIBLE,
                            root.findViewById<View>(R.id.widget_streak_group).visibility)
                        var measuredLabels = 0
                        for (id in listOf(R.id.widget_subtitle, R.id.widget_streak, R.id.widget_streak_unit)) {
                            val label = root.findViewById<TextView>(id)
                            val hiddenStreak = streak == 0 && id in listOf(R.id.widget_streak, R.id.widget_streak_unit)
                            if (label.visibility != View.VISIBLE || hiddenStreak) continue
                            measuredLabels += 1
                            assertTrue(label.layout.lineCount >= 1)
                            if (textScale == 1f) assertEquals(1, label.layout.lineCount)
                            assertEquals(label.text.length, label.layout.getLineEnd(label.layout.lineCount - 1))
                            for (line in 0 until label.layout.lineCount) {
                                assertEquals(0, label.layout.getEllipsisCount(line))
                                assertTrue(label.layout.getLineWidth(line) <= label.width + 1f)
                            }
                            val bounds = Rect()
                            label.getDrawingRect(bounds)
                            root.offsetDescendantRectToMyCoords(label, bounds)
                            assertTrue(bounds.bottom <= header.bottom)
                            assertTrue(bounds.top >= header.top)
                            assertTrue(label.layout.height <= label.height)
                        }
                        assertTrue(measuredLabels >= 1)
                    }
                }
            }
        }
    }

    private fun assertHeaderAtContentSize(
        views: android.widget.RemoteViews,
        widthDp: Float,
        heightDp: Float,
        expectedUnitVisibility: Int
    ) {
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            val density = context.resources.displayMetrics.density
            val contentWidthPx = (widthDp * density).toInt()
            val contentHeightPx = (heightDp * density).toInt()

            hostView.updateAppWidgetSize(
                Bundle(),
                widthDp.toInt(),
                heightDp.toInt(),
                widthDp.toInt(),
                heightDp.toInt()
            )
            layoutHost(contentWidthPx, contentHeightPx)
            hostView.updateAppWidget(views)
            layoutHost(contentWidthPx, contentHeightPx)

            assertEquals(
                "streak unit visibility at ${contentWidthPx}px, ${contentWidthPx / density}dp",
                expectedUnitVisibility,
                hostView.findViewById<View>(R.id.widget_streak_unit).visibility
            )
            assertEquals("3 of 7", text(R.id.widget_subtitle))
            assertEquals("3 of 7 completed", contentDescription(R.id.widget_subtitle))
            assertEquals("12", text(R.id.widget_streak))
            assertEquals("Refresh", contentDescription(R.id.widget_refresh))
        }
    }

    /** Draws the card at each size, in each theme and state, to PNG files for a look beside the drawing. */
    @Test
    fun drawsThePicturesOfTheCard() {
        val out = java.io.File(context.getExternalFilesDir(null), "widget-pictures").apply { mkdirs() }
        val preferences = context.getSharedPreferences("orbit_widget_cache", Context.MODE_PRIVATE)
        fun habit(n: Int, title: String, time: String?, done: Boolean = false) =
            ApiHabit("habit-$n", title, done, false, time, null, null, false, null)
        val six = listOf(
            habit(1, "Take my medicine", "08:00"), habit(2, "Go for a run", "18:00").copy(children = (1..4).map { habit(20 + it, "Part $it", null, it <= 2) }), habit(3, "Read", "21:30"),
            habit(4, "Drink water", null), habit(5, "Wake up on time", "07:00", true), habit(6, "Stretch", null)
        )
        for ((name, habits) in listOf("habits" to six, "done" to six.map { it.copy(isCompleted = true, children = it.children?.map { child -> child.copy(isCompleted = true) }) }, "out" to six, "tomorrow" to listOf(habit(7, "Wake up on time", "07:00"), habit(8, "Read", "21:30")))) {
            OrbitWidgetModule.getEncryptedPrefs(context).edit().apply {
                if (name == "out") remove(AUTH_TOKEN_KEY) else putString(AUTH_TOKEN_KEY, SIGNED_IN_TOKEN)
            }.commit()
            preferences.edit().clear().putString("lang", "en")
                .putString("habits_json", Gson().toJson(HabitWidgetResponse(0, "en", true, 12, habits)))
                .putString("habits_session", OrbitWidgetModule.sessionKey(SIGNED_IN_TOKEN))
                .putLong("habits_updated_at", System.currentTimeMillis()).commit()
            for ((widthDp, heightDp) in SUPPORTED_SIZES) {
                val factory = OrbitWidgetFactory(context, appWidgetId, heightDp, widthDp)
                if (name != "out") factory.onDataSetChanged()
                for (nightMode in listOf(Configuration.UI_MODE_NIGHT_NO, Configuration.UI_MODE_NIGHT_YES)) {
                    val configuration = Configuration(context.resources.configuration).apply {
                        uiMode = (uiMode and Configuration.UI_MODE_NIGHT_MASK.inv()) or nightMode
                    }
                    val themedContext = context.createConfigurationContext(configuration)
                    InstrumentationRegistry.getInstrumentation().runOnMainSync {
                        val manager = AppWidgetManager.getInstance(themedContext)
                        hostView = appWidgetHost.createView(themedContext, appWidgetId, manager.getAppWidgetInfo(appWidgetId))
                        val density = themedContext.resources.displayMetrics.density
                        val widthPx = (widthDp * density).toInt()
                        val heightPx = (heightDp * density).toInt()
                        val views = OrbitWidgetProvider.buildWidgetRemoteViews(
                            themedContext, appWidgetId, widthPx, heightPx, name == "out", listOf(SizeF(widthDp, heightDp))
                        )
                        hostView.updateAppWidgetSize(Bundle(), widthDp.toInt(), heightDp.toInt(), widthDp.toInt(), heightDp.toInt())
                        hostView.updateAppWidget(views)
                        layoutHost(widthPx, heightPx)
                        val list = hostView.findViewById<ListView>(R.id.widget_list)
                        list.adapter = object : BaseAdapter() {
                            override fun getCount() = if (name == "out") 0 else factory.count
                            override fun getItem(position: Int) = position
                            override fun getItemId(position: Int) = position.toLong()
                            override fun getView(position: Int, convertView: View?, parent: ViewGroup): View =
                                factory.getViewAt(position).apply(themedContext, parent)
                        }
                        layoutHost(widthPx, heightPx)
                        val bitmap = android.graphics.Bitmap.createBitmap(hostView.width, hostView.height, android.graphics.Bitmap.Config.ARGB_8888)
                        bitmap.eraseColor(if (nightMode == Configuration.UI_MODE_NIGHT_YES) 0xFF09090B.toInt() else 0xFFFAFAFA.toInt())
                        hostView.draw(android.graphics.Canvas(bitmap))
                        val mode = if (nightMode == Configuration.UI_MODE_NIGHT_YES) "dark" else "light"
                        val dump = StringBuilder()
                        fun walk(view: View, depth: Int) {
                            val id = if (view.id != View.NO_ID) runCatching { view.resources.getResourceEntryName(view.id) }.getOrDefault("?") else "-"
                            dump.append("  ".repeat(depth)).append("$id vis=${view.visibility} ${view.width}x${view.height} bg=${view.background?.javaClass?.simpleName}\n")
                            if (view is ViewGroup) for (i in 0 until view.childCount) walk(view.getChildAt(i), depth + 1)
                        }
                        walk(hostView, 0)
                        java.io.File(out, "$mode-$name-${widthDp.toInt()}x${heightDp.toInt()}.txt").writeText(dump.toString())
                        java.io.FileOutputStream(java.io.File(out, "$mode-$name-${widthDp.toInt()}x${heightDp.toInt()}.png")).use {
                            bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it)
                        }
                    }
                }
                factory.onDestroy()
            }
        }
        OrbitWidgetModule.getEncryptedPrefs(context).edit().putString(AUTH_TOKEN_KEY, SIGNED_IN_TOKEN).commit()
    }

    /** Pads the span so that the host's own width, which excludes its padding, is the one asked for. */
    private fun layoutHost(contentWidthPx: Int, contentHeightPx: Int) {
        val widthPx = contentWidthPx + hostView.paddingLeft + hostView.paddingRight
        val heightPx = contentHeightPx + hostView.paddingTop + hostView.paddingBottom
        hostView.measure(
            View.MeasureSpec.makeMeasureSpec(widthPx, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(heightPx, View.MeasureSpec.EXACTLY)
        )
        hostView.layout(0, 0, widthPx, heightPx)
    }

    private fun text(viewId: Int): String {
        return hostView.findViewById<TextView>(viewId).text.toString()
    }

    private fun contentDescription(viewId: Int): String {
        return hostView.findViewById<View>(viewId).contentDescription.toString()
    }

    companion object {
        private val SUPPORTED_SIZES = listOf(336f to 96f, 336f to 192f, 336f to 288f, 160f to 192f)
        private const val AUTH_TOKEN_KEY = "auth_token"
        private const val SIGNED_IN_TOKEN = "widget-instrumentation-session"
        private const val HOST_ID = 490
        private const val COMPACT_WIDTH_DP = 160f
        private const val EXPANDED_WIDTH_DP = 250f
        private const val WIDE_WIDTH_DP = 336f
        private const val SHORT_HEIGHT_DP = 96f
        private const val DEFAULT_HEIGHT_DP = 192f
        private const val TALL_HEIGHT_DP = 288f
    }
}
