package org.useorbit.app.widget
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import androidx.core.content.ContextCompat
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.SizeF
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import java.util.Locale
import java.util.concurrent.TimeUnit

class OrbitWidgetProvider : AppWidgetProvider() {

    companion object {
        const val ACTION_REFRESH = "org.useorbit.app.widget.ACTION_REFRESH"
        private const val WORK_NAME = "orbit_widget_sync"
        private const val REFRESH_TIMEOUT_WORK_NAME = "orbit_widget_refresh_timeout"
        private const val WIDGET_REFRESH_TIMEOUT_MS = 12_000L
        internal const val STREAK_UNIT_BREAKPOINT_DP = 200f
        internal const val FRONT_STATE = "front_state"
        internal const val FRONT_TITLE = "front_title"
        internal const val FRONT_NOTE = "front_note"
        internal const val NARROW_WIDTH_DP = 160f
        internal const val FOUR_BY_ONE_HEIGHT_DP = 96f
        internal const val FOUR_BY_TWO_HEIGHT_DP = 192f
        internal const val FOUR_BY_THREE_HEIGHT_DP = 288f
        internal const val TWO_BY_TWO_HEIGHT_DP = 192f
        internal const val EXTRA_WIDGET_WIDTH_DP = "widget_width_dp"
        internal const val EXTRA_WIDGET_HEIGHT_DP = "widget_height_dp"
        internal const val EXTRA_ROW_WIDTH_DP = "widget_row_width_dp"
        // The widget's own minResizeWidth. A compact key sitting on the breakpoint would
        // win the nearest-distance tie just above it and hide the unit there.
        private const val COMPACT_IDEAL_WIDTH_DP = 110f
        internal const val CACHE_REFRESHING = "refresh_loading"
        /** The save time of habits whose day ended. A new save has another time, so it ends the state. */
        internal const val CACHE_DAY_OVER = "day_over_saved_at"
        internal const val CACHE_LOADING_SKELETON = "loading_skeleton"
        internal fun renderSessionKey(appWidgetId: Int, widgetHeightDp: Float): String =
            "render_session_${appWidgetId}_${widgetHeightDp}"
        // Every region that opens the app. The whole card is one tap target, per the drawing's
        // touch note, and only the refresh is its own.
        private val OPEN_APP_TARGETS = intArrayOf(
            R.id.widget_root,
            R.id.widget_front,
            R.id.widget_header_container,
            R.id.widget_empty,
            R.id.widget_loading
        )

        fun updateWidgetLayout(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int
        ) {
            try {
                OrbitWidgetModule.widgetPublisher.publish(
                    build = { renderWidget(context, appWidgetManager, appWidgetId) },
                    publishViews = { views -> appWidgetManager.updateAppWidget(appWidgetId, views) }
                )
            } catch (_: Exception) {
                runCatching {
                    OrbitWidgetModule.widgetPublisher.publish(
                        build = { buildFallbackViews(context) },
                        publishViews = { views -> appWidgetManager.updateAppWidget(appWidgetId, views) }
                    )
                }
            }
        }

        private fun buildFallbackViews(context: Context): RemoteViews {
            val fallback = RemoteViews(context.packageName, R.layout.widget_layout)
            applyOpenAppActions(context, fallback)
            fallback.setViewVisibility(R.id.widget_list, View.GONE)
            if (isSignedOut(context)) {
                applySignedOutCard(context, fallback)
            } else {
                showRefresh(fallback)
                fallback.setViewVisibility(R.id.widget_loading, View.VISIBLE)
            }
            return fallback
        }

        /** Signed out: no refresh. Every signed-out path goes through here. */
        fun hideRefresh(views: RemoteViews) {
            views.setViewVisibility(R.id.widget_refresh, View.GONE)
            views.setViewVisibility(R.id.widget_header_right, View.GONE)
        }

        /** Signed in and idle: the refresh is enabled. */
        fun showRefresh(views: RemoteViews) {
            applyRefreshingState(views, false)
        }

        /**
         * Refreshing keeps the refresh glyph in place, disabled and dimmed (a widget cannot pulse), and
         * dims the existing rows. No shape draws behind the glyph. The control itself is named Refreshing while it waits.
         */
        private fun applyRefreshingState(views: RemoteViews, refreshing: Boolean) {
            views.setViewVisibility(R.id.widget_refresh, View.VISIBLE)
            views.setBoolean(R.id.widget_refresh, "setEnabled", !refreshing)
            views.setFloat(R.id.widget_refresh, "setAlpha", if (refreshing) 0.4f else 1f)
            views.setViewVisibility(R.id.widget_header_right, View.VISIBLE)
            views.setFloat(R.id.widget_list, "setAlpha", if (refreshing) 0.6f else 1f)
        }

        fun isSignedOut(context: Context): Boolean = OrbitWidgetModule.getToken(context) == null

        // Submit a complete signed-out card because the host may inflate fresh RemoteViews.
        // A text-only update would inherit signed-in defaults without the open-app action.
        fun applyOpenAppActions(context: Context, views: RemoteViews) {
            val openAppIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)
                ?: Intent(Intent.ACTION_VIEW, Uri.parse("https://app.useorbit.org"))
            val openApp = PendingIntent.getActivity(
                context, 0, openAppIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setPendingIntentTemplate(R.id.widget_list, openApp)
            for (target in OPEN_APP_TARGETS) views.setOnClickPendingIntent(target, openApp)
        }

        /**
         * The habit in front, with Orbit as a still picture and the large check. `done` is the orange card of a day with nothing left,
         * and `out` is the card with no account, where Orbit sleeps and the whole card opens the app. Neither card has a list or a
         * footer, so the done card carries the refresh itself.
         */
        private fun applyFront(
            context: Context,
            views: RemoteViews,
            colorModes: WidgetColorModes,
            plan: WidgetLayoutPlan,
            state: String,
            prefs: android.content.SharedPreferences,
            narrow: Boolean,
            stacked: Boolean,
            frontHeightPx: Int?
        ) {
            val lang = cachedLanguage(context)
            views.setViewVisibility(R.id.widget_front, if (state == "none") View.GONE else View.VISIBLE)
            if (!plan.footerShown) views.setViewVisibility(R.id.widget_header_container, View.GONE)
            if (state == "none") return
            val out = state == "out"
            val done = state == "done"
            val title = when {
                out -> OrbitWidgetFactory.tr(context, lang, WidgetString.SIGN_IN)
                done -> OrbitWidgetFactory.tr(context, lang, WidgetString.ALL_CLEAR)
                else -> prefs.getString(FRONT_TITLE, "") ?: ""
            }
            val note = if (out) "" else prefs.getString(FRONT_NOTE, "") ?: ""
            views.setTextViewText(R.id.widget_front_title, title)
            views.setTextViewText(R.id.widget_front_note, note)
            views.setViewVisibility(R.id.widget_front_note, if (note.isEmpty()) View.GONE else View.VISIBLE)
            views.setImageViewResource(
                R.id.widget_orbit,
                when {
                    out -> R.drawable.widget_orbit_asleep
                    done -> R.drawable.widget_orbit_done
                    else -> R.drawable.widget_orbit
                }
            )
            views.setViewVisibility(R.id.widget_front_check, if (state == "habit" && !narrow) View.VISIBLE else View.GONE)
            views.setViewVisibility(R.id.widget_front_refresh, if (done && !stacked) View.VISIBLE else View.GONE)
            if (!stacked) views.setInt(R.id.widget_front_title, "setMaxLines", if (narrow) 3 else 2)
            if (frontHeightPx != null) {
                views.setViewLayoutHeight(R.id.widget_front, frontHeightPx.toFloat(), TypedValue.COMPLEX_UNIT_PX)
            }
            if (done) {
                views.setTextColor(R.id.widget_front_title, android.graphics.Color.WHITE)
                views.setTextColor(R.id.widget_front_note, android.graphics.Color.WHITE)
                if (stacked) {
                    // The small done card keeps its footer for the refresh alone, on the orange.
                    views.setViewVisibility(R.id.widget_subtitle, View.GONE)
                    views.setViewVisibility(R.id.widget_streak_group, View.GONE)
                    views.setInt(R.id.widget_refresh, "setColorFilter", android.graphics.Color.WHITE)
                }
            } else {
                views.setModeAwareColor(R.id.widget_front_title, "setTextColor", colorModes) { it.textPrimary }
                views.setModeAwareColor(R.id.widget_front_note, "setTextColor", colorModes) { it.textMuted }
            }
        }

        fun applySignedOutCard(context: Context, views: RemoteViews) {
            val lang = cachedLanguage(context)
            views.setTextViewText(
                R.id.widget_subtitle,
                OrbitWidgetFactory.tr(context, lang, WidgetString.SIGN_IN)
            )
            views.setContentDescription(
                R.id.widget_subtitle,
                OrbitWidgetFactory.tr(context, lang, WidgetString.SIGN_IN)
            )
            views.setTextViewText(
                R.id.widget_empty_text,
                OrbitWidgetFactory.tr(context, lang, WidgetString.SIGN_IN)
            )
            views.setViewVisibility(R.id.widget_streak_group, View.GONE)
            views.setViewVisibility(R.id.widget_loading, View.GONE)
            // The list is empty when signed out, so the empty view is what the card actually shows.
            views.setViewVisibility(R.id.widget_empty, View.VISIBLE)
            hideRefresh(views)
        }

        fun cachedLanguage(context: Context): String {
            val prefs = context.getSharedPreferences("orbit_widget_cache", Context.MODE_PRIVATE)
            return prefs.getString("lang", null)
                ?: if (Locale.getDefault().language == "pt") "pt-BR" else "en"
        }

        private fun renderWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int
        ): RemoteViews {
            val density = context.resources.displayMetrics.density
            val displayMetrics = context.resources.displayMetrics
            val options = appWidgetManager.getAppWidgetOptions(appWidgetId)
            val maxWidthDp = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 0)
            val maxHeightDp = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0)
            val bgWidth = (if (maxWidthDp > 0) (maxWidthDp * density).toInt() else displayMetrics.widthPixels)
                .coerceIn(1, displayMetrics.widthPixels)
            val bgHeight = (if (maxHeightDp > 0) (maxHeightDp * density).toInt() else displayMetrics.heightPixels / 2)
                .coerceIn(1, displayMetrics.heightPixels / 2)

            return buildWidgetRemoteViews(
                context,
                appWidgetId,
                bgWidth,
                bgHeight,
                isSignedOut(context) || isWidgetDayOver(context.getSharedPreferences("orbit_widget_cache", Context.MODE_PRIVATE)),
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    options.getParcelableArrayList<SizeF>(AppWidgetManager.OPTION_APPWIDGET_SIZES).orEmpty()
                } else emptyList()
            )
        }

        /**
         * RemoteViews chooses the fitting key with the nearest two-dimensional distance, so keying
         * those variants at the drawn 336dp width would let the height-matched narrow child beat
         * them at intermediate widths such as 250 by 192dp.
         */
        internal fun buildWidgetRemoteViews(
            context: Context,
            appWidgetId: Int,
            bgWidth: Int,
            bgHeight: Int,
            signedOut: Boolean,
            hostSizes: List<SizeF> = emptyList()
        ): RemoteViews {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
                return buildWidgetViews(
                    context,
                    appWidgetId,
                    bgWidth,
                    signedOut,
                    View.VISIBLE,
                    bgHeight / context.resources.displayMetrics.density,
                    bgWidth / context.resources.displayMetrics.density
                )
            }

            val compactViews = buildWidgetViews(
                context,
                appWidgetId,
                bgWidth,
                signedOut,
                View.GONE,
                FOUR_BY_ONE_HEIGHT_DP
            )
            val fourByOneViews = buildWidgetViews(
                context,
                appWidgetId,
                bgWidth,
                signedOut,
                View.VISIBLE,
                FOUR_BY_ONE_HEIGHT_DP
            )
            val fourByTwoViews = buildWidgetViews(
                context,
                appWidgetId,
                bgWidth,
                signedOut,
                View.VISIBLE,
                FOUR_BY_TWO_HEIGHT_DP
            )
            val fourByThreeViews = buildWidgetViews(
                context,
                appWidgetId,
                bgWidth,
                signedOut,
                View.VISIBLE,
                FOUR_BY_THREE_HEIGHT_DP
            )
            val twoByTwoViews = buildWidgetViews(
                context,
                appWidgetId,
                bgWidth,
                signedOut,
                View.GONE,
                TWO_BY_TWO_HEIGHT_DP
            )
            val layouts = mutableMapOf(
                SizeF(COMPACT_IDEAL_WIDTH_DP, 1f) to compactViews,
                SizeF(STREAK_UNIT_BREAKPOINT_DP + 1f, FOUR_BY_ONE_HEIGHT_DP) to fourByOneViews,
                SizeF(STREAK_UNIT_BREAKPOINT_DP + 1f, FOUR_BY_TWO_HEIGHT_DP) to fourByTwoViews,
                SizeF(STREAK_UNIT_BREAKPOINT_DP + 1f, FOUR_BY_THREE_HEIGHT_DP) to fourByThreeViews,
                SizeF(NARROW_WIDTH_DP, TWO_BY_TWO_HEIGHT_DP) to twoByTwoViews
            )
            for (size in hostSizes) {
                layouts[size] = buildWidgetViews(
                    context, appWidgetId, (size.width * context.resources.displayMetrics.density).toInt(),
                    signedOut, if (size.width > STREAK_UNIT_BREAKPOINT_DP) View.VISIBLE else View.GONE,
                    size.height, size.width
                )
            }
            return RemoteViews(layouts)
        }

        /** The count reads "1 of 6", and a screen reader hears "1 of 6 completed". The rest of the list is named in the footer. */
        private fun applyProgressSummary(
            context: Context,
            views: RemoteViews,
            lang: String,
            syncedOnce: Boolean,
            completedCount: Int,
            habitCount: Int,
            moreCount: Int
        ) {
            val of = OrbitWidgetFactory.tr(context, lang, WidgetString.OF)
            val progressText = if (syncedOnce) "$completedCount $of $habitCount" else ""
            val subtitleDescription = if (syncedOnce) {
                "$progressText ${OrbitWidgetFactory.tr(context, lang, WidgetString.COMPLETED)}"
            } else {
                ""
            }
            views.setTextViewText(R.id.widget_subtitle, progressText)
            views.setContentDescription(R.id.widget_subtitle, subtitleDescription)
            views.setViewVisibility(R.id.widget_subtitle, View.VISIBLE)
            views.setViewVisibility(R.id.widget_more, if (moreCount > 0) View.VISIBLE else View.GONE)
            if (moreCount > 0) {
                views.setTextViewText(R.id.widget_more, OrbitWidgetFactory.tr(context, lang, WidgetString.MORE, moreCount))
                views.setContentDescription(
                    R.id.widget_more, OrbitWidgetFactory.tr(context, lang, WidgetString.MORE_DESCRIPTION, moreCount)
                )
            }
        }

        private fun buildWidgetViews(
            context: Context,
            appWidgetId: Int,
            bgWidth: Int,
            signedOut: Boolean,
            streakUnitVisibility: Int,
            widgetHeightDp: Float,
            hostWidthDp: Float? = null
        ): RemoteViews {
            val colorModes = OrbitWidgetFactory.getThemeColorModes(context)
            val density = context.resources.displayMetrics.density
            val widgetWidthDp = hostWidthDp
                ?: if (streakUnitVisibility == View.GONE) NARROW_WIDTH_DP else STREAK_UNIT_BREAKPOINT_DP + 1f
            // WHY: a wide size key states only a lower bound, so its rows take the host maximum width.
            val rowWidthDp = hostWidthDp ?: if (streakUnitVisibility == View.GONE) NARROW_WIDTH_DP else bgWidth / density

            // Read cached header from SharedPreferences
            val prefs = context.getSharedPreferences("orbit_widget_cache", Context.MODE_PRIVATE)
            val lang = cachedLanguage(context)
            val ownsRows = !signedOut && OrbitWidgetModule.getToken(context)?.let {
                OrbitWidgetModule.sessionKey(it) == prefs.getString(
                    renderSessionKey(appWidgetId, widgetHeightDp), null
                )
            } == true
            val habitCount = if (ownsRows) prefs.getInt("habit_count", 0) else 0
            val completedCount = if (ownsRows) prefs.getInt("completed_count", 0) else 0
            val streak = if (ownsRows) prefs.getInt("user_streak", 0) else 0
            val emptyReason = prefs.getString("empty_reason", null)
            val syncedOnce = ownsRows && prefs.getLong("habits_updated_at", 0L) > 0L
            val refreshing = prefs.getBoolean(CACHE_REFRESHING, false)
            val showSkeleton = !signedOut && (!ownsRows || prefs.getBoolean(CACHE_LOADING_SKELETON, !syncedOnce))

            val rowCount = if (showSkeleton) 5 else if (ownsRows) prefs.getInt("row_count", 0) else 0
            val frontState = when {
                signedOut -> "out"
                showSkeleton -> "none"
                else -> prefs.getString(FRONT_STATE, "none") ?: "none"
            }
            val narrow = widgetWidthDp <= STREAK_UNIT_BREAKPOINT_DP
            val stackedHeader = narrow && widgetHeightDp >= TWO_BY_TWO_HEIGHT_DP
            val plan = planWidget(widgetHeightDp, stackedHeader, frontState, rowCount)
            val geometry = plan.geometry
            val frontShown = frontState != "none"
            val layout = if (stackedHeader) {
                R.layout.widget_layout_stacked
            } else R.layout.widget_layout
            val views = RemoteViews(context.packageName, layout)
            views.setInt(R.id.widget_header_height, "setHeight", (plan.footerDp * density).toInt())
            views.setInt(
                R.id.widget_content_height, "setHeight", (geometry.contentHeightDp * density).toInt()
            )
            views.setViewVisibility(
                R.id.widget_content,
                if (plan.footerShown && (geometry.visibleRowCount > 0 || showSkeleton || (frontState == "none" && rowCount == 0))) View.VISIBLE else View.GONE
            )
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                views.setViewLayoutHeight(
                    R.id.widget_content, (geometry.contentHeightDp * density).toInt().toFloat(), TypedValue.COMPLEX_UNIT_PX
                )
            }

            // Widget background: flat surface with a hairline border (lift, not gradient).
            val doneColor = ContextCompat.getColor(context, R.color.widget_primary)
            val done = frontState == "done"
            val lightFill = if (done) doneColor else colorModes.light.background
            val darkFill = if (done) doneColor else colorModes.dark.background
            val lightBackground = OrbitWidgetFactory.createRoundedBitmap(
                bgWidth, (geometry.cardHeightDp * density).toInt(), lightFill,
                24f * density, 0f, lightFill
            )
            val darkBackground = OrbitWidgetFactory.createRoundedBitmap(
                bgWidth, (geometry.cardHeightDp * density).toInt(), darkFill,
                24f * density, 0f, darkFill
            )
            views.setModeAwareBitmap(R.id.widget_bg, lightBackground, darkBackground)

            // Apply dynamic text colors
            // The footer words stay on fg-3: fg-4 measures 2.83 dark and 3.48 light as small text against a 4.5 floor.
            views.setModeAwareColor(R.id.widget_subtitle, "setTextColor", colorModes) { it.textMuted }
            views.setModeAwareColor(R.id.widget_more, "setTextColor", colorModes) { it.textMuted }
            views.setModeAwareColor(R.id.widget_empty_text, "setTextColor", colorModes) { it.textPrimary }
            views.setModeAwareColor(R.id.widget_streak_unit, "setTextColor", colorModes) { it.textMuted }
            val unitVisibility = if (widgetWidthDp <= STREAK_UNIT_BREAKPOINT_DP) View.GONE else streakUnitVisibility
            views.setViewVisibility(R.id.widget_streak_unit, unitVisibility)

            // Refresh icon tint
            views.setModeAwareColor(R.id.widget_refresh, "setColorFilter", colorModes) { it.textMuted }
            val refreshDescription = OrbitWidgetFactory.tr(
                context,
                lang,
                if (refreshing) WidgetString.REFRESHING else WidgetString.REFRESH
            )
            views.setContentDescription(R.id.widget_refresh, refreshDescription)
            views.setContentDescription(
                R.id.widget_loading,
                OrbitWidgetFactory.tr(context, lang, WidgetString.LOADING)
            )

            views.setModeAwareColor(R.id.widget_streak, "setTextColor", colorModes) { it.streakText }
            if (signedOut) {
                // The drawn signed-out card carries no control at all: its one action is the whole
                // card, and a refresh that cannot sign anyone in is a control that does not work.
                applySignedOutCard(context, views)
            } else {
                applyProgressSummary(
                    context, views, lang, syncedOnce, completedCount, habitCount,
                    if (narrow) 0 else geometry.remainderCount
                )
                val streakVisible = if (streak > 0) View.VISIBLE else View.GONE
                views.setTextViewText(R.id.widget_streak, "$streak")
                views.setTextViewText(
                    R.id.widget_streak_unit,
                    OrbitWidgetFactory.streakUnit(context, lang, streak)
                )
                views.setViewVisibility(R.id.widget_streak_group, streakVisible)
                views.setTextViewText(
                    R.id.widget_empty_text,
                    OrbitWidgetFactory.tr(context, lang, emptyWidgetString(emptyReason))
                )
                applyRefreshingState(views, refreshing)
            }

            views.setViewVisibility(
                R.id.widget_loading,
                if (!signedOut && showSkeleton) View.VISIBLE else View.GONE
            )
            views.setViewVisibility(R.id.widget_list, if (ownsRows && !showSkeleton && geometry.visibleRowCount > 0) View.VISIBLE else View.GONE)

            // Set up the RemoteViews adapter for the list
            val serviceIntent = Intent(context, OrbitWidgetService::class.java).apply {
                putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
                putExtra(EXTRA_ROW_WIDTH_DP, rowWidthDp)
                putExtra(EXTRA_WIDGET_HEIGHT_DP, widgetHeightDp)
                putExtra(EXTRA_WIDGET_WIDTH_DP, widgetWidthDp)
                data = Uri.parse(toUri(Intent.URI_INTENT_SCHEME))
            }
            views.setRemoteAdapter(R.id.widget_list, serviceIntent)

            applyOpenAppActions(context, views)
            val frontPx = if (frontShown && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) (plan.frontDp * density).toInt() else null
            applyFront(context, views, colorModes, plan, frontState, prefs, narrow, stackedHeader, frontPx)
            views.setViewVisibility(
                R.id.widget_empty,
                if (!signedOut && !frontShown && !showSkeleton && rowCount == 0) View.VISIBLE else View.GONE
            )

            // Refresh button triggers data reload
            val refreshIntent = Intent(context, OrbitWidgetProvider::class.java).apply {
                action = ACTION_REFRESH
            }
            val refreshPendingIntent = PendingIntent.getBroadcast(
                context, 1, refreshIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_refresh, refreshPendingIntent)
            views.setOnClickPendingIntent(R.id.widget_front_refresh, refreshPendingIntent)
            return views
        }
    }

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        enqueueUpdate(context) { applicationContext ->
            for (appWidgetId in appWidgetIds) {
                updateWidgetLayout(applicationContext, appWidgetManager, appWidgetId)
            }
            // Trigger data refresh (not just layout rebuild) on periodic updates
            appWidgetManager.notifyAppWidgetViewDataChanged(appWidgetIds, R.id.widget_list)
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)

        if (intent.action == ACTION_REFRESH) {
            enqueueUpdate(context) { applicationContext -> refreshWidgets(applicationContext) }
        }
    }

    private fun refreshWidgets(context: Context) {
        val appWidgetManager = AppWidgetManager.getInstance(context)
        val appWidgetIds = appWidgetManager.getAppWidgetIds(
            android.content.ComponentName(context, OrbitWidgetProvider::class.java)
        )
        // Show the refreshing state immediately, unless there is nothing to refresh
        if (isSignedOut(context)) {
            for (id in appWidgetIds) updateWidgetLayout(context, appWidgetManager, id)
            return
        }
        context.getSharedPreferences("orbit_widget_cache", Context.MODE_PRIVATE)
            .edit()
            .putBoolean(CACHE_REFRESHING, true)
            .apply()
        // This intermediate state is visible while the network load runs. A full render keeps
        // both size-keyed children current and also reapplies the complete mode-aware palette.
        for (id in appWidgetIds) updateWidgetLayout(context, appWidgetManager, id)
        // Trigger data reload (factory restores refresh button when done)
        scheduleRefreshTimeout(context)
        appWidgetManager.notifyAppWidgetViewDataChanged(appWidgetIds, R.id.widget_list)
    }

    override fun onAppWidgetOptionsChanged(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: Bundle
    ) {
        super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions)
        // A resize changes the background bitmap's pixel dimensions, and nothing else re-renders
        // on resize, so the card would keep a bitmap cut for the old size.
        enqueueUpdate(context) { applicationContext ->
            updateWidgetLayout(applicationContext, appWidgetManager, appWidgetId)
        }
    }

    private fun enqueueUpdate(context: Context, update: (Context) -> Unit) {
        val pendingResult = goAsync()
        val applicationContext = context.applicationContext
        OrbitWidgetModule.enqueueWidgetUpdate(onComplete = { pendingResult?.finish() }) {
            update(applicationContext)
        }
    }

    override fun onEnabled(context: Context) {
        schedulePeriodicSync(context)
    }

    override fun onDisabled(context: Context) {
        WorkManager.getInstance(context).cancelUniqueWork(WORK_NAME)
        WorkManager.getInstance(context).cancelUniqueWork(REFRESH_TIMEOUT_WORK_NAME)
    }

    private fun scheduleRefreshTimeout(context: Context) {
        val workRequest = OneTimeWorkRequestBuilder<OrbitWidgetRefreshTimeoutWorker>()
            .setInitialDelay(WIDGET_REFRESH_TIMEOUT_MS, TimeUnit.MILLISECONDS)
            .build()

        WorkManager.getInstance(context).enqueueUniqueWork(
            REFRESH_TIMEOUT_WORK_NAME,
            ExistingWorkPolicy.REPLACE,
            workRequest
        )
    }

    private fun schedulePeriodicSync(context: Context) {
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()

        val workRequest = PeriodicWorkRequestBuilder<OrbitWidgetWorker>(30, TimeUnit.MINUTES)
            .setConstraints(constraints)
            .build()

        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            WORK_NAME,
            ExistingPeriodicWorkPolicy.KEEP,
            workRequest
        )
    }
}
