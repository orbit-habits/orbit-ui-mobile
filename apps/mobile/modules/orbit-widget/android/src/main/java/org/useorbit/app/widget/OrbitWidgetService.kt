package org.useorbit.app.widget
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.Icon
import android.os.Build
import android.util.Log
import android.widget.RemoteViews
import android.widget.RemoteViewsService
import com.google.gson.Gson
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone
import java.text.DateFormatSymbols

class OrbitWidgetService : RemoteViewsService() {
    override fun onGetViewFactory(intent: Intent): RemoteViewsFactory {
        val widthDp = intent.getFloatExtra(OrbitWidgetProvider.EXTRA_WIDGET_WIDTH_DP, 336f)
        return OrbitWidgetFactory(
            applicationContext,
            intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID),
            intent.getFloatExtra(
                OrbitWidgetProvider.EXTRA_WIDGET_HEIGHT_DP,
                OrbitWidgetProvider.FOUR_BY_TWO_HEIGHT_DP
            ),
            widthDp,
            intent.getFloatExtra(OrbitWidgetProvider.EXTRA_ROW_WIDTH_DP, widthDp)
        )
    }
}

data class HabitItem(
    val id: String,
    val title: String,
    val isCompleted: Boolean,
    val isOverdue: Boolean,
    val dueTime: String?,
    val checklistChecked: Int,
    val checklistTotal: Int,
    val isBadHabit: Boolean,
    val depth: Int,
    val hasChildren: Boolean,
    val childrenDone: Int,
    val childrenTotal: Int,
    val deeperCount: Int
)

data class ApiHabit(
    val id: String,
    val title: String,
    val isCompleted: Boolean,
    val isOverdue: Boolean,
    val dueTime: String?,
    val checklistChecked: Int?,
    val checklistTotal: Int?,
    val isBadHabit: Boolean,
    val children: List<ApiHabit>?
)

data class HabitWidgetResponse(
    val dayOffset: Int,
    val language: String?,
    val uses24HourClock: Boolean? = null,
    val currentStreak: Int?,
    val items: List<ApiHabit>?,
    val emptyReason: String? = null
)

internal enum class WidgetString(val resourceId: Int) {
    TOMORROW(R.string.widget_tomorrow),
    OF(R.string.widget_of),
    COMPLETED(R.string.widget_completed),
    ALL_CLEAR(R.string.widget_all_clear),
    NOTHING_SCHEDULED(R.string.widget_nothing_scheduled),
    SIGN_IN(R.string.widget_sign_in),
    REFRESH(R.string.widget_refresh),
    REFRESHING(R.string.widget_refreshing),
    LOADING(R.string.widget_loading),
    CHECKLIST_BADGE(R.string.widget_checklist_badge),
    DEEPER_COUNT(R.string.widget_deeper_count),
    STATUS_DONE(R.string.widget_status_done),
    STATUS_OVERDUE(R.string.widget_status_overdue),
    STATUS_PENDING(R.string.widget_status_pending),
    MORE(R.string.widget_more),
    MORE_DESCRIPTION(R.string.widget_more_description)
}

internal fun emptyWidgetString(emptyReason: String?): WidgetString =
    when (emptyReason) {
        "nothing-scheduled" -> WidgetString.NOTHING_SCHEDULED
        else -> WidgetString.ALL_CLEAR
    }

internal data class WidgetDayState(
    val habits: List<HabitItem>,
    val completedCount: Int,
    val totalCount: Int,
    val isTomorrow: Boolean
)

internal fun isWidgetDayOver(prefs: android.content.SharedPreferences): Boolean {
    val endedSave = prefs.getLong(OrbitWidgetProvider.CACHE_DAY_OVER, 0L)
    return endedSave > 0L && endedSave == prefs.getLong("habits_updated_at", 0L)
}

/** The saved habits belong to one day, so on another day the card never shows them as today. */
internal fun isSameWidgetDay(savedAt: Long, now: Long, zone: TimeZone = TimeZone.getDefault()): Boolean {
    val saved = Calendar.getInstance(zone).apply { timeInMillis = savedAt }
    val current = Calendar.getInstance(zone).apply { timeInMillis = now }
    return saved.get(Calendar.YEAR) == current.get(Calendar.YEAR) && saved.get(Calendar.DAY_OF_YEAR) == current.get(Calendar.DAY_OF_YEAR)
}

internal fun prepareWidgetDay(apiHabits: List<ApiHabit>, dayOffset: Int): WidgetDayState {
    val isTomorrow = dayOffset == 1
    val habits = flattenHabits(apiHabits, isTomorrow)
    var totalCount = 0
    var completedCount = 0

    for (habit in habits.filter { it.depth == 0 }) {
        if (habit.childrenTotal > 0) {
            totalCount += habit.childrenTotal
            completedCount += habit.childrenDone
        } else if (!habit.isBadHabit) {
            totalCount += 1
            if (habit.isCompleted) completedCount += 1
        }
    }

    return WidgetDayState(habits, completedCount, totalCount, isTomorrow)
}

private fun flattenHabits(apiHabits: List<ApiHabit>, isTomorrow: Boolean): List<HabitItem> {
    val result = mutableListOf<HabitItem>()
    for (habit in apiHabits) {
        val children = habit.children ?: emptyList()
        val countingChildren = children.filter { !it.isBadHabit }
        val allChildrenDone = !isTomorrow && countingChildren.isNotEmpty() &&
            countingChildren.all { it.isCompleted }
        val done = !isTomorrow && (habit.isCompleted || allChildrenDone)
        val childrenDone = if (isTomorrow) 0 else countingChildren.count { it.isCompleted }
        result.add(
            HabitItem(
                id = habit.id,
                title = habit.title,
                isCompleted = done,
                isOverdue = !isTomorrow && !done && habit.isOverdue,
                dueTime = habit.dueTime,
                checklistChecked = habit.checklistChecked ?: 0,
                checklistTotal = habit.checklistTotal ?: 0,
                isBadHabit = habit.isBadHabit,
                depth = 0,
                hasChildren = children.isNotEmpty(),
                childrenDone = childrenDone,
                childrenTotal = countingChildren.size,
                deeperCount = 0
            )
        )
        for (child in children) {
            val childDone = !isTomorrow && child.isCompleted
            result.add(
                HabitItem(
                    id = child.id,
                    title = child.title,
                    isCompleted = childDone,
                    isOverdue = !isTomorrow && !childDone && child.isOverdue,
                    dueTime = child.dueTime,
                    checklistChecked = child.checklistChecked ?: 0,
                    checklistTotal = child.checklistTotal ?: 0,
                    isBadHabit = child.isBadHabit,
                    depth = 1,
                    hasChildren = false,
                    childrenDone = 0,
                    childrenTotal = 0,
                    deeperCount = countDescendants(child)
                )
            )
        }
    }
    return result
}

private fun countDescendants(habit: ApiHabit): Int {
    val children = habit.children.orEmpty()
    return children.size + children.sumOf(::countDescendants)
}

/** Resolved granted token colors for the active scheme + mode, synced from JS. */
data class WidgetColors(
    val background: Int,
    val surface: Int,
    val surfaceGround: Int,
    val textPrimary: Int,
    val textSecondary: Int,
    val textMuted: Int,
    val border: Int,
    val borderMuted: Int,
    val overdue: Int,
    val streakText: Int,
    val statusEmpty: Int
)

data class WidgetColorModes(
    val light: WidgetColors,
    val dark: WidgetColors
)

internal fun RemoteViews.setModeAwareColor(
    viewId: Int,
    methodName: String,
    colorModes: WidgetColorModes,
    color: (WidgetColors) -> Int
) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        setColorInt(viewId, methodName, color(colorModes.light), color(colorModes.dark))
    }
}

internal fun RemoteViews.setModeAwareBitmap(
    viewId: Int,
    lightBitmap: Bitmap,
    darkBitmap: Bitmap
) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        setIcon(
            viewId,
            "setImageIcon",
            Icon.createWithBitmap(lightBitmap),
            Icon.createWithBitmap(darkBitmap)
        )
    }
}

class OrbitWidgetFactory(
    private val context: Context,
    appWidgetId: Int,
    private val widgetHeightDp: Float,
    private val widgetWidthDp: Float,
    private val rowWidthDp: Float = widgetWidthDp
) : RemoteViewsService.RemoteViewsFactory {

    private val renderSessionKey = OrbitWidgetProvider.renderSessionKey(appWidgetId, widgetHeightDp)
    private var habits: List<HabitItem> = emptyList()
    private var habitsSession: String? = null
    private var lang: String = "en"
    private var uses24HourClock: Boolean? = null
    private var colorModes: WidgetColorModes = defaultColorModes()

    companion object {
        /** The host comes from the build: `plugins/widget-api-base.js` writes it to the app manifest, as it writes `OrbitWidgetAPIBase` for iOS (#2714). */
        private const val API_BASE_KEY = "org.useorbit.app.widget.API_BASE"
        private const val TAG = "OrbitWidget"
        private const val FRESH_WINDOW_MS = 15_000L

        // Cap rasterized background bitmaps. Android rejects a widget update whose
        // summed RemoteViews bitmap memory (card background + every inlined list-item
        // background) exceeds ~6x the screen; full-resolution rasters blew past it
        // ("exceeds maximum bitmap memory usage"). Consumer ImageViews are fitXY, so a
        // capped bitmap upscales to fill with the radius/stroke scaled to match.
        private const val MAX_BITMAP_DIMENSION = 512

        /** WHY: --bg is the terminal fallback when a synced value is malformed. */
        private const val SAFE_FALLBACK = 0xFF09090B.toInt()

        internal fun tr(
            context: Context,
            lang: String,
            string: WidgetString,
            vararg formatArgs: Any
        ): String {
            val localeTag = if (lang.startsWith("pt", ignoreCase = true)) "pt-BR" else "en"
            val configuration = Configuration(context.resources.configuration).apply {
                setLocale(Locale.forLanguageTag(localeTag))
            }
            return context.createConfigurationContext(configuration)
                .getString(string.resourceId, *formatArgs)
        }

        internal fun streakUnit(context: Context, lang: String, streak: Int): String {
            val localeTag = if (lang.startsWith("pt", ignoreCase = true)) "pt-BR" else "en"
            val configuration = Configuration(context.resources.configuration).apply {
                setLocale(Locale.forLanguageTag(localeTag))
            }
            return context.createConfigurationContext(configuration).resources
                .getQuantityString(R.plurals.widget_streak_unit, streak)
        }

        private fun fallbackColors(mode: String): Map<String, String> =
            if (mode == "dark") WidgetColorFallbacks.dark else WidgetColorFallbacks.light

        /** Resolves mode-qualified tokens while retaining this binary's palette for legacy calls. */
        private fun readColor(
            prefs: android.content.SharedPreferences,
            mode: String,
            token: String
        ): Int {
            val fallback = fallbackColors(mode).getValue(token)
            // WHY: #1419 legacy colors describe one appearance of the other widget design.
            if (!prefs.getBoolean("theme_mode_preferences", false)) return fallbackColor(mode, token)
            val preferenceKey = "${OrbitWidgetModule.COLOR_KEY_PREFIX}${mode}_$token"
            val value = prefs.getString(preferenceKey, fallback) ?: fallback
            return parseColor(value, fallback)
        }

        private fun fallbackColor(mode: String, token: String): Int {
            val value = fallbackColors(mode).getValue(token)
            return parseColor(value, value)
        }

        private fun defaultColors(mode: String): WidgetColors {
            return WidgetColors(
                background = fallbackColor(mode, "background"),
                surface = fallbackColor(mode, "surface"),
                surfaceGround = fallbackColor(mode, "surfaceGround"),
                textPrimary = fallbackColor(mode, "textPrimary"),
                textSecondary = fallbackColor(mode, "textSecondary"),
                textMuted = fallbackColor(mode, "textMuted"),
                border = fallbackColor(mode, "border"),
                borderMuted = fallbackColor(mode, "borderMuted"),
                overdue = fallbackColor(mode, "overdue"),
                streakText = fallbackColor(mode, "streakText"),
                statusEmpty = fallbackColor(mode, "statusEmpty")
            )
        }

        /** Generated light/dark bootstrap colors for the first paint before JS syncs. */
        fun defaultColorModes(): WidgetColorModes = WidgetColorModes(
            light = defaultColors("light"),
            dark = defaultColors("dark")
        )

        private fun readColors(
            prefs: android.content.SharedPreferences,
            mode: String
        ): WidgetColors {
            return WidgetColors(
                background = readColor(prefs, mode, "background"),
                surface = readColor(prefs, mode, "surface"),
                surfaceGround = readColor(prefs, mode, "surfaceGround"),
                textPrimary = readColor(prefs, mode, "textPrimary"),
                textSecondary = readColor(prefs, mode, "textSecondary"),
                textMuted = readColor(prefs, mode, "textMuted"),
                border = readColor(prefs, mode, "border"),
                borderMuted = readColor(prefs, mode, "borderMuted"),
                overdue = readColor(prefs, mode, "overdue"),
                streakText = readColor(prefs, mode, "streakText"),
                statusEmpty = readColor(prefs, mode, "statusEmpty")
            )
        }

        fun getThemeColorModes(context: Context): WidgetColorModes {
            val prefs = context.getSharedPreferences("orbit_widget_cache", Context.MODE_PRIVATE)
            return WidgetColorModes(
                light = readColors(prefs, "light"),
                dark = readColors(prefs, "dark")
            )
        }

        /**
         * Parses a CSS color string (`#rrggbb`, `#aarrggbb`, or `rgba(r, g, b, a)`)
         * into an ARGB int, falling back when the value is malformed.
         */
        fun parseColor(value: String, fallback: String): Int {
            val trimmed = value.trim()
            if (trimmed.isEmpty()) {
                val trimmedFallback = fallback.trim()
                return if (trimmedFallback.isEmpty() || trimmedFallback == trimmed) {
                    SAFE_FALLBACK
                } else {
                    parseColor(trimmedFallback, "")
                }
            }
            return try {
                if (trimmed.startsWith("rgba(") || trimmed.startsWith("rgb(")) {
                    parseRgba(trimmed)
                } else {
                    Color.parseColor(trimmed)
                }
            } catch (_: Exception) {
                val trimmedFallback = fallback.trim()
                if (trimmedFallback.isEmpty() || trimmedFallback == trimmed) {
                    SAFE_FALLBACK
                } else {
                    parseColor(trimmedFallback, "")
                }
            }
        }

        private fun parseRgba(value: String): Int {
            val parts = value
                .substringAfter('(')
                .substringBefore(')')
                .split(',')
                .map { it.trim() }
            val r = parts[0].toFloat().toInt().coerceIn(0, 255)
            val g = parts[1].toFloat().toInt().coerceIn(0, 255)
            val b = parts[2].toFloat().toInt().coerceIn(0, 255)
            val a = if (parts.size > 3) (parts[3].toFloat() * 255f).toInt().coerceIn(0, 255) else 255
            return Color.argb(a, r, g, b)
        }

        fun createRoundedBitmap(
            width: Int, height: Int, color: Int,
            cornerRadius: Float, strokeWidth: Float = 0f, strokeColor: Int = 0
        ): Bitmap {
            val rawWidth = width.coerceAtLeast(1)
            val rawHeight = height.coerceAtLeast(1)
            val scale = minOf(1f, MAX_BITMAP_DIMENSION.toFloat() / maxOf(rawWidth, rawHeight))
            val safeWidth = (rawWidth * scale).toInt().coerceAtLeast(1)
            val safeHeight = (rawHeight * scale).toInt().coerceAtLeast(1)
            val scaledRadius = cornerRadius * scale
            val scaledStroke = if (strokeWidth > 0f) (strokeWidth * scale).coerceAtLeast(1f) else 0f
            val bitmap = Bitmap.createBitmap(safeWidth, safeHeight, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bitmap)
            val drawable = GradientDrawable().apply {
                setColor(color)
                setCornerRadius(scaledRadius)
                if (scaledStroke > 0f) setStroke(scaledStroke.toInt().coerceAtLeast(1), strokeColor)
            }
            drawable.setBounds(0, 0, safeWidth, safeHeight)
            drawable.draw(canvas)
            return bitmap
        }

    }

    override fun onCreate() {}

    // WHY: #1656 a factory callback must return before a provider publish can convert its adapter.
    private fun renderWidgets() {
        OrbitWidgetModule.enqueueWidgetUpdate {
            val appWidgetManager = AppWidgetManager.getInstance(context)
            val widgetIds = appWidgetManager.getAppWidgetIds(
                ComponentName(context, OrbitWidgetProvider::class.java)
            )
            for (id in widgetIds) {
                OrbitWidgetProvider.updateWidgetLayout(context, appWidgetManager, id)
            }
        }
    }

    private fun cardState(): List<Any?> = synchronized(OrbitWidgetModule.accountRenderLock) {
        val prefs = context.getSharedPreferences("orbit_widget_cache", Context.MODE_PRIVATE)
        listOf(
            prefs.getString(renderSessionKey, null),
            prefs.getString(OrbitWidgetProvider.FRONT_STATE, null),
            prefs.getString(OrbitWidgetProvider.FRONT_TITLE, null),
            prefs.getString(OrbitWidgetProvider.FRONT_NOTE, null),
            prefs.getInt("row_count", 0),
            prefs.getInt("habit_count", 0),
            prefs.getInt("completed_count", 0),
            prefs.getInt("user_streak", 0),
            prefs.getString("lang", null),
            prefs.getString("empty_reason", null),
            prefs.getLong("habits_updated_at", 0L) > 0L,
            isWidgetDayOver(prefs),
            prefs.getBoolean(OrbitWidgetProvider.CACHE_REFRESHING, false),
            prefs.getBoolean(OrbitWidgetProvider.CACHE_LOADING_SKELETON, false)
        )
    }

    /** Clears only this factory. The provider derives its loading or signed-out card from ownership. */
    private fun renderPlaceholder(dayOver: Boolean = false) {
        habits = emptyList()
        habitsSession = null

        val prefs = context.getSharedPreferences("orbit_widget_cache", Context.MODE_PRIVATE)
        prefs.edit()
            .remove(renderSessionKey)
            .putLong(OrbitWidgetProvider.CACHE_DAY_OVER, if (dayOver) prefs.getLong("habits_updated_at", 0L) else 0L)
            .putBoolean(OrbitWidgetProvider.CACHE_REFRESHING, false)
            .apply()
    }

    override fun onDataSetChanged() {
        val previousCardState = cardState()
        try {
            loadWidgetData()
        } catch (_: Exception) {
            runCatching {
                val signedOut = OrbitWidgetProvider.isSignedOut(context)
                val prefs = context.getSharedPreferences("orbit_widget_cache", Context.MODE_PRIVATE)
                val showSkeleton = !signedOut && prefs.getLong("habits_updated_at", 0L) <= 0L
                prefs.edit()
                    .putBoolean(OrbitWidgetProvider.CACHE_REFRESHING, false)
                    .putBoolean(OrbitWidgetProvider.CACHE_LOADING_SKELETON, showSkeleton)
                    .apply()
            }
        }
        // A publish converts the adapter again; unchanged card state must end that cycle.
        if (cardState() != previousCardState) renderWidgets()
    }

    private var frontState = "none"

    private fun loadWidgetData() {
        colorModes = getThemeColorModes(context)
        val token = synchronized(OrbitWidgetModule.accountRenderLock) {
            val currentToken = OrbitWidgetModule.getToken(context)
            if (currentToken == null) {
                renderPlaceholder()
                return
            }
            currentToken
        }

        val widgetData = resolveWidgetData(token)

        // A slow fetch must still own the account before publishing its rows.
        // Clear rows after sign-out or account change; keep them after token rotation.
        synchronized(OrbitWidgetModule.accountRenderLock) {
            val currentToken = OrbitWidgetModule.getToken(context)
            if (currentToken == null) {
                habits = emptyList()
                habitsSession = null
                return
            }
            if (OrbitWidgetModule.sessionKey(currentToken) != OrbitWidgetModule.sessionKey(token)) {
                habits = emptyList()
                habitsSession = null
                return
            }
            if (currentToken != token) {
                return
            }
            // The cache is account-scoped, so even a write that landed before this check is unreadable
            // by another account. These returns only avoid rendering a result somebody else supersedes.

            if (widgetData == null) {
                val prefs = context.getSharedPreferences("orbit_widget_cache", Context.MODE_PRIVATE)
                renderPlaceholder(dayOver = prefs.getString("habits_session", null) == OrbitWidgetModule.sessionKey(token)
                    && !isSameWidgetDay(prefs.getLong("habits_updated_at", 0L), System.currentTimeMillis()))
                return
            }

            lang = detectLanguage(widgetData.language)
            uses24HourClock = widgetData.uses24HourClock
            val streak = widgetData.currentStreak ?: 0
            val dayState = prepareWidgetDay(widgetData.items ?: emptyList(), widgetData.dayOffset)
            val front = if (dayState.isTomorrow) null else dayState.habits.firstOrNull { it.depth == 0 && !it.isCompleted && !it.isBadHabit }
            habits = if (front == null) dayState.habits else dayState.habits.filterNot { it === front }
            val frontShown = front != null || (dayState.totalCount > 0 && (dayState.completedCount >= dayState.totalCount || dayState.isTomorrow))
            frontState = when {
                front != null -> "habit"
                frontShown -> "done"
                else -> "none"
            }
            habitsSession = OrbitWidgetModule.sessionKey(token)
            // Cache the card state for the provider to read
            val prefs = context.getSharedPreferences("orbit_widget_cache", Context.MODE_PRIVATE)
            prefs.edit()
                .putInt("row_count", habits.size)
                .putInt("habit_count", dayState.totalCount)
                .putInt("completed_count", dayState.completedCount)
                .putInt("user_streak", streak)
                .putString("lang", lang)
                .putString("empty_reason", widgetData.emptyReason)
                .putString(OrbitWidgetProvider.FRONT_STATE, frontState)
                .putString(OrbitWidgetProvider.FRONT_TITLE, front?.title ?: "")
                .putString(OrbitWidgetProvider.FRONT_NOTE, when {
                    front != null -> front.dueTime?.takeIf { it.isNotEmpty() }?.let { formatWidgetTime(it, uses24HourClock, Locale.forLanguageTag(lang)) } ?: ""
                    dayState.isTomorrow -> dayState.habits.firstOrNull { it.depth == 0 }?.let { "${tr(context, lang, WidgetString.TOMORROW)}: ${it.title}" } ?: ""
                    else -> ""
                })
                .putString(renderSessionKey, OrbitWidgetModule.sessionKey(token))
                .putLong(OrbitWidgetProvider.CACHE_DAY_OVER, 0L)
                .putBoolean(OrbitWidgetProvider.CACHE_REFRESHING, false)
                .putBoolean(OrbitWidgetProvider.CACHE_LOADING_SKELETON, false)
                .apply()
        }
    }

    private fun detectLanguage(language: String?): String {
        // Use language from widget API if available
        if (language != null) return language

        // Fall back to cached value
        val prefs = context.getSharedPreferences("orbit_widget_cache", Context.MODE_PRIVATE)
        val cached = prefs.getString("lang", null)
        if (cached != null) return cached

        // Fall back to device locale
        val deviceLocale = Locale.getDefault().language
        return if (deviceLocale == "pt") "pt-BR" else "en"
    }

    /**
     * Returns parsed widget data, preferring a recent app-pushed cache, then a live fetch, then
     * the last cached payload of the same day. Only the network fetch can fail, so a blip or a blocked
     * binder-thread request degrades to stale data instead of a blank list.
     */
    private fun resolveWidgetData(token: String): HabitWidgetResponse? {
        val prefs = context.getSharedPreferences("orbit_widget_cache", Context.MODE_PRIVATE)
        val session = OrbitWidgetModule.sessionKey(token)
        val savedAt = prefs.getLong("habits_updated_at", 0L)
        val cachedData = if (prefs.getString("habits_session", null) == session && isSameWidgetDay(savedAt, System.currentTimeMillis())) {
            parseWidgetResponse(prefs.getString("habits_json", null))
        } else {
            null
        }
        val cacheAge = System.currentTimeMillis() - savedAt
        if (cachedData != null && cacheAge in 0L..FRESH_WINDOW_MS) {
            return cachedData
        }

        val freshJson = fetchWidget(token)
        val freshData = parseWidgetResponse(freshJson)
        if (freshData != null && freshJson != null) {
            prefs.edit()
                .putString("habits_json", freshJson)
                .putString("habits_session", session)
                .putLong("habits_updated_at", System.currentTimeMillis())
                .apply()
            return freshData
        }

        return cachedData
    }

    private fun parseWidgetResponse(json: String?): HabitWidgetResponse? {
        if (json.isNullOrBlank()) return null
        return try {
            Gson().fromJson(json, HabitWidgetResponse::class.java)
        } catch (e: Exception) {
            Log.w(TAG, "widget parse error: ${e.javaClass.simpleName}: ${e.message}")
            null
        }
    }

    private fun apiBase(): String? = runCatching {
        val info = context.packageManager.getApplicationInfo(context.packageName, PackageManager.GET_META_DATA)
        info.metaData?.getString(API_BASE_KEY)?.takeIf { it.isNotBlank() }
    }.getOrNull()

    private fun fetchWidget(token: String): String? {
        val base = apiBase() ?: run {
            Log.w(TAG, "widget fetch skipped: the app manifest has no $API_BASE_KEY")
            return null
        }
        return try {
            val url = URL("$base/api/habits/widget")
            val conn = url.openConnection() as HttpURLConnection
            conn.requestMethod = "GET"
            conn.setRequestProperty("Authorization", "Bearer $token")
            conn.setRequestProperty("Accept", "application/json")
            conn.connectTimeout = 5000
            conn.readTimeout = 5000

            val code = conn.responseCode
            if (code == 200) {
                val reader = BufferedReader(InputStreamReader(conn.inputStream))
                val response = reader.readText()
                reader.close()
                response
            } else {
                Log.w(TAG, "widget fetch failed with HTTP $code")
                null
            }
        } catch (e: Exception) {
            Log.w(TAG, "widget fetch error: ${e.javaClass.simpleName}: ${e.message}")
            null
        }
    }

    override fun onDestroy() {
        habits = emptyList()
    }

    override fun getCount(): Int = runCatching {
        if (habitsSession != OrbitWidgetModule.getToken(context)?.let { OrbitWidgetModule.sessionKey(it) }) {
            return@runCatching 0
        }
        planWidget(widgetHeightDp, isStacked(), frontState, habits.size).geometry.visibleRowCount
    }.getOrDefault(0)

    private fun isStacked(): Boolean =
        widgetWidthDp <= OrbitWidgetProvider.STREAK_UNIT_BREAKPOINT_DP && widgetHeightDp >= OrbitWidgetProvider.TWO_BY_TWO_HEIGHT_DP

    override fun getViewAt(position: Int): RemoteViews {
        return try {
            buildItemView(position)
        } catch (_: Exception) {
            RemoteViews(context.packageName, R.layout.widget_item)
        }
    }

    private fun buildItemView(position: Int): RemoteViews {
        if (habitsSession != OrbitWidgetModule.getToken(context)?.let { OrbitWidgetModule.sessionKey(it) }) {
            return RemoteViews(context.packageName, R.layout.widget_item)
        }
        val geometry = planWidget(widgetHeightDp, isStacked(), frontState, habits.size).geometry
        val views = RemoteViews(context.packageName, R.layout.widget_item)
        if (position >= geometry.visibleRowCount) return views

        val habit = habits[position]
        val isChild = habit.depth > 0
        applyItemTitle(views, habit, isChild)
        applyStatusMark(views, habit)
        applyDueTime(views, habit)
        applyBadges(views, habit)

        views.setOnClickFillInIntent(R.id.widget_item_container, Intent())
        return views
    }

    private fun applyItemTitle(views: RemoteViews, habit: HabitItem, isChild: Boolean) {
        val resources = context.resources
        val inline = resources.getDimensionPixelSize(R.dimen.widget_row_inset_inline)
        val block = resources.getDimensionPixelSize(R.dimen.widget_row_inset_block)
        val start = if (isChild) resources.getDimensionPixelSize(R.dimen.widget_child_inset) else inline
        views.setViewPadding(R.id.widget_item_content, start, block, inline, block)
        views.setTextViewText(R.id.item_title, habit.title)
        views.setBoolean(R.id.item_title, "setEnabled", !habit.isCompleted)
        if (habit.isCompleted) {
            views.setModeAwareColor(R.id.item_title, "setTextColor", colorModes) { it.textMuted }
        } else {
            views.setModeAwareColor(R.id.item_title, "setTextColor", colorModes) { it.textPrimary }
        }
    }

    /**
     * The mark is the ONLY place a row says done, overdue or pending: the title and the due time
     * never name the state. So it carries an accessible name beside the icon and the colour, or
     * the state is readable by sight alone.
     */
    private fun applyStatusMark(views: RemoteViews, habit: HabitItem) {
        val (icon, description) = when {
            habit.isCompleted -> R.drawable.widget_status_done to WidgetString.STATUS_DONE
            habit.isOverdue -> R.drawable.widget_status_overdue to WidgetString.STATUS_OVERDUE
            else -> R.drawable.widget_status_pending to WidgetString.STATUS_PENDING
        }
        views.setImageViewResource(R.id.item_status_icon, icon)
        views.setContentDescription(R.id.item_status_icon, tr(context, lang, description))
        when {
            habit.isCompleted ->
                views.setModeAwareColor(R.id.item_status_icon, "setColorFilter", colorModes) { it.textPrimary }
            habit.isOverdue ->
                views.setModeAwareColor(R.id.item_status_icon, "setColorFilter", colorModes) { it.overdue }
            else ->
                views.setModeAwareColor(R.id.item_status_icon, "setColorFilter", colorModes) { it.statusEmpty }
        }
    }

    private fun applyBadges(views: RemoteViews, habit: HabitItem) {
        val showsExtras = widgetRowShowsExtras(rowWidthDp, context.resources.configuration.fontScale)
        if (showsExtras && habit.hasChildren) {
            views.setTextViewText(
                R.id.item_children_badge,
                "${habit.childrenDone}/${habit.childrenTotal}"
            )
            views.setViewVisibility(R.id.item_children_badge, android.view.View.VISIBLE)
            views.setModeAwareColor(
                R.id.item_children_badge,
                "setTextColor",
                colorModes
            ) { it.textMuted }
        } else {
            views.setViewVisibility(R.id.item_children_badge, android.view.View.GONE)
        }
        if (showsExtras && habit.checklistTotal > 0) {
            val checklistProgress = "${habit.checklistChecked}/${habit.checklistTotal}"
            views.setTextViewText(
                R.id.item_checklist_badge,
                tr(context, lang, WidgetString.CHECKLIST_BADGE, checklistProgress)
            )
            views.setViewVisibility(R.id.item_checklist_badge, android.view.View.VISIBLE)
            views.setModeAwareColor(R.id.item_checklist_badge, "setTextColor", colorModes) { it.textSecondary }
        } else {
            views.setViewVisibility(R.id.item_checklist_badge, android.view.View.GONE)
        }

        if (showsExtras && habit.deeperCount > 0) {
            views.setTextViewText(
                R.id.item_deeper_count,
                tr(context, lang, WidgetString.DEEPER_COUNT, habit.deeperCount)
            )
            views.setViewVisibility(R.id.item_deeper_count, android.view.View.VISIBLE)
            views.setModeAwareColor(
                R.id.item_deeper_count,
                "setTextColor",
                colorModes
            ) { it.textMuted }
        } else {
            views.setViewVisibility(R.id.item_deeper_count, android.view.View.GONE)
        }
    }

    private fun applyDueTime(views: RemoteViews, habit: HabitItem) {
        val dueTime = habit.dueTime
        val childCountTakesPlace = habit.hasChildren &&
            widgetRowShowsExtras(rowWidthDp, context.resources.configuration.fontScale)
        if (widgetWidthDp <= OrbitWidgetProvider.STREAK_UNIT_BREAKPOINT_DP || dueTime.isNullOrEmpty() || childCountTakesPlace) {
            views.setViewVisibility(R.id.item_time, android.view.View.GONE)
            views.setViewVisibility(R.id.item_time_overdue, android.view.View.GONE)
            return
        }

        val formattedTime = formatWidgetTime(dueTime, uses24HourClock, Locale.forLanguageTag(lang))
        if (habit.isOverdue && !habit.isCompleted) {
            views.setTextViewText(R.id.item_time_overdue, formattedTime)
            views.setViewVisibility(R.id.item_time, android.view.View.GONE)
            views.setViewVisibility(R.id.item_time_overdue, android.view.View.VISIBLE)
            views.setModeAwareColor(
                R.id.item_time_overdue,
                "setTextColor",
                colorModes
            ) { it.overdue }
            return
        }

        views.setTextViewText(R.id.item_time, formattedTime)
        views.setViewVisibility(R.id.item_time, android.view.View.VISIBLE)
        views.setViewVisibility(R.id.item_time_overdue, android.view.View.GONE)
        views.setModeAwareColor(R.id.item_time, "setTextColor", colorModes) { it.textMuted }
    }

    override fun getLoadingView(): RemoteViews? = null

    override fun getViewTypeCount(): Int = 2

    override fun getItemId(position: Int): Long = position.toLong()

    override fun hasStableIds(): Boolean = false

}

internal fun formatWidgetTime(time: String, uses24HourClock: Boolean?, locale: Locale): String {
    val parts = time.split(":")
    if (parts.size < 2) return time
    val hour = parts[0].toIntOrNull() ?: return time
    val minute = parts[1].toIntOrNull() ?: return time
    if (hour !in 0..23 || minute !in 0..59) return time
    if (uses24HourClock != false) return "%02d:%02d".format(Locale.ROOT, hour, minute)
    val period = DateFormatSymbols.getInstance(locale).amPmStrings[if (hour < 12) 0 else 1]
    return "%d:%02d %s".format(locale, (hour + 11) % 12 + 1, minute, period)
}
