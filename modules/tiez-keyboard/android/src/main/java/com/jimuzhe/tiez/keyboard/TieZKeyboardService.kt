package com.jimuzhe.tiez.keyboard

import android.annotation.SuppressLint
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.inputmethodservice.InputMethodService
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.text.TextUtils
import android.util.LruCache
import android.util.TypedValue
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.core.text.HtmlCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.core.view.inputmethod.EditorInfoCompat
import androidx.core.view.inputmethod.InputConnectionCompat
import androidx.core.view.inputmethod.InputContentInfoCompat
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private data class KeyboardPalette(
  val isDark: Boolean,
  val background: Int,
  val textPrimary: Int,
  val textSecondary: Int,
  val textMuted: Int,
  val fill: Int,
  val ripple: Int,
  val line: Int,
  val accent: Int,
  val success: Int
) {
  companion object {
    fun forConfig(config: Configuration): KeyboardPalette {
      val dark = (config.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
      return if (dark) {
        KeyboardPalette(
          isDark = true,
          background = Color.parseColor("#1B1B1E"),
          textPrimary = Color.parseColor("#F4F4F5"),
          textSecondary = Color.parseColor("#A1A1AA"),
          textMuted = Color.parseColor("#71717A"),
          fill = Color.argb(26, 255, 255, 255),
          ripple = Color.argb(38, 255, 255, 255),
          line = Color.argb(31, 255, 255, 255),
          accent = Color.parseColor("#0A84FF"),
          success = Color.parseColor("#22C55E")
        )
      } else {
        KeyboardPalette(
          isDark = false,
          background = Color.parseColor("#F2F3F5"),
          textPrimary = Color.parseColor("#18181B"),
          textSecondary = Color.parseColor("#71717A"),
          textMuted = Color.parseColor("#A1A1AA"),
          fill = Color.argb(16, 0, 0, 0),
          ripple = Color.argb(28, 0, 0, 0),
          line = Color.argb(26, 0, 0, 0),
          accent = Color.parseColor("#007AFF"),
          success = Color.parseColor("#16A34A")
        )
      }
    }
  }
}

class TieZKeyboardService : InputMethodService() {
  private lateinit var strings: Context

  private fun loadLanguage() {
    val tag = getSharedPreferences("TieZ", MODE_PRIVATE).getString("language", "system")
    strings = if (tag == null || tag == "system") this else {
      val config = Configuration(resources.configuration)
      config.setLocale(Locale.forLanguageTag(tag))
      createConfigurationContext(config)
    }
  }

  private fun keyboardText(id: Int, vararg args: Any): String = strings.getString(id, *args)

  private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
  private val mainHandler = Handler(Looper.getMainLooper())

  private var palette: KeyboardPalette = KeyboardPalette(
    isDark = false,
    background = Color.parseColor("#F2F3F5"),
    textPrimary = Color.parseColor("#18181B"),
    textSecondary = Color.parseColor("#71717A"),
    textMuted = Color.parseColor("#A1A1AA"),
    fill = Color.argb(16, 0, 0, 0),
    ripple = Color.argb(28, 0, 0, 0),
    line = Color.argb(26, 0, 0, 0),
    accent = Color.parseColor("#007AFF"),
    success = Color.parseColor("#16A34A")
  )

  private lateinit var rootView: LinearLayout
  private lateinit var toolbarView: LinearLayout
  private lateinit var globeButton: ImageButton
  private lateinit var transferButton: ImageButton
  private lateinit var refreshButton: ImageButton
  private lateinit var refreshSpinner: ProgressBar
  private lateinit var statusView: TextView
  private lateinit var deleteButton: ImageButton
  private lateinit var topDivider: View
  private lateinit var swipeRefresh: SwipeRefreshLayout
  private lateinit var recyclerView: RecyclerView
  private lateinit var emptyContainer: LinearLayout
  private lateinit var emptyIcon: ImageView
  private lateinit var emptyTitle: TextView
  private lateinit var emptyDetail: TextView
  private lateinit var dividerDecoration: HairlineDividerDecoration
  private lateinit var adapter: HistoryAdapter

  private var items: List<KeyboardClipboardItem> = emptyList()
  private var updatedAt: Long? = null
  private var refreshStatus: String? = null
  private var tempStatus: String? = null
  private var tempStatusColor: Int? = null

  private var refreshGeneration = 0
  private var refreshJob: Job? = null
  private var actionJob: Job? = null
  private var statusResetJob: Job? = null
  private var autoSwitchJob: Job? = null

  private var deleteHeld = false
  private var deleteTicks = 0
  private var deleteRunnable: Runnable? = null

  private val thumbnailCache = object : LruCache<String, Bitmap>(2 * 1024 * 1024) {
    override fun sizeOf(key: String, value: Bitmap): Int = maxOf(value.allocationByteCount, 1)
  }
  private val pendingThumbnails = HashSet<String>()
  private val thumbnailJobs = HashMap<String, Job>()

  override fun onEvaluateFullscreenMode(): Boolean = false

  @SuppressLint("ClickableViewAccessibility")
  override fun onCreateInputView(): View {
    palette = KeyboardPalette.forConfig(resources.configuration)

    loadLanguage()
    rootView = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      layoutParams = ViewGroup.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.WRAP_CONTENT
      )
    }

    ViewCompat.setOnApplyWindowInsetsListener(rootView) { view, insets ->
      val navBottom = insets.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom
      view.setPadding(0, 0, 0, navBottom)
      insets
    }

    toolbarView = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setPadding(dp(8), dp(2), dp(8), dp(2))
      layoutParams = LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        dp(44)
      )
    }

    globeButton = createToolbarButton(R.drawable.ic_tz_globe, keyboardText(R.string.tz_switch_keyboard_short), dp(38)).apply {
      setOnClickListener {
        hapticKey(this)
        switchToPreviousOrPickIme()
      }
      setOnLongClickListener {
        hapticKey(this)
        showImePicker()
        true
      }
    }

    transferButton = createToolbarButton(R.drawable.ic_tz_send, keyboardText(R.string.tz_open_transfer), dp(38)).apply {
      setOnClickListener {
        hapticKey(this)
        openTransferScreen()
      }
    }

    val refreshSlot = FrameLayout(this).apply {
      layoutParams = LinearLayout.LayoutParams(dp(38), dp(38))
    }
    refreshButton = createToolbarButton(R.drawable.ic_tz_refresh, keyboardText(R.string.tz_refresh_now), dp(38)).apply {
      layoutParams = FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT,
        FrameLayout.LayoutParams.MATCH_PARENT
      )
      setOnClickListener {
        hapticKey(this)
        refreshNow()
      }
    }
    refreshSpinner = ProgressBar(this, null, android.R.attr.progressBarStyleSmall).apply {
      visibility = View.GONE
      isIndeterminate = true
      layoutParams = FrameLayout.LayoutParams(dp(18), dp(18), Gravity.CENTER)
    }
    refreshSlot.addView(refreshButton)
    refreshSlot.addView(refreshSpinner)

    statusView = TextView(this).apply {
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
      gravity = Gravity.CENTER
      maxLines = 1
      ellipsize = TextUtils.TruncateAt.END
      setPadding(dp(6), 0, dp(6), 0)
      layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
    }

    var deleteHandledByTouch = false
    deleteButton = createToolbarButton(R.drawable.ic_tz_backspace, keyboardText(R.string.tz_delete), dp(44)).apply {
      setOnClickListener {
        if (deleteHandledByTouch) {
          deleteHandledByTouch = false
          return@setOnClickListener
        }
        deleteOnce()
      }
      setOnTouchListener { v, event ->
        when (event.actionMasked) {
          MotionEvent.ACTION_DOWN -> {
            deleteHandledByTouch = true
            v.isPressed = true
            startDeleting()
            true
          }
          MotionEvent.ACTION_UP -> {
            v.isPressed = false
            stopDeleting()
            v.performClick()
            true
          }
          MotionEvent.ACTION_CANCEL -> {
            deleteHandledByTouch = false
            v.isPressed = false
            stopDeleting()
            true
          }
          else -> false
        }
      }
    }

    toolbarView.addView(globeButton)
    toolbarView.addView(transferButton)
    toolbarView.addView(refreshSlot)
    toolbarView.addView(statusView)
    toolbarView.addView(deleteButton)

    topDivider = View(this).apply {
      layoutParams = LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        maxOf(1, (resources.displayMetrics.density * 0.5f).toInt())
      )
    }

    val contentHeight = dp(224)
    val contentFrame = FrameLayout(this).apply {
      layoutParams = LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        contentHeight
      )
    }

    swipeRefresh = SwipeRefreshLayout(this).apply {
      layoutParams = FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT,
        FrameLayout.LayoutParams.MATCH_PARENT
      )
      setOnRefreshListener {
        hapticKey(this)
        refreshHistory(manual = true)
      }
    }

    adapter = HistoryAdapter()
    dividerDecoration = HairlineDividerDecoration(dp(16), maxOf(1f, resources.displayMetrics.density * 0.5f))
    recyclerView = RecyclerView(this).apply {
      layoutManager = LinearLayoutManager(this@TieZKeyboardService)
      adapter = this@TieZKeyboardService.adapter
      overScrollMode = View.OVER_SCROLL_IF_CONTENT_SCROLLS
      clipToPadding = false
      itemAnimator = null
      addItemDecoration(dividerDecoration)
      layoutParams = ViewGroup.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT
      )
    }
    swipeRefresh.addView(recyclerView)

    emptyContainer = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER
      setPadding(dp(28), dp(12), dp(28), dp(16))
      visibility = View.GONE
      layoutParams = FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT,
        FrameLayout.LayoutParams.MATCH_PARENT
      )
    }
    emptyIcon = ImageView(this).apply {
      layoutParams = LinearLayout.LayoutParams(dp(24), dp(24)).apply {
        bottomMargin = dp(8)
      }
      scaleType = ImageView.ScaleType.FIT_CENTER
    }
    emptyTitle = TextView(this).apply {
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
      setTypeface(Typeface.DEFAULT, Typeface.BOLD)
      gravity = Gravity.CENTER
      layoutParams = LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.WRAP_CONTENT,
        ViewGroup.LayoutParams.WRAP_CONTENT
      ).apply {
        bottomMargin = dp(4)
      }
    }
    emptyDetail = TextView(this).apply {
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
      gravity = Gravity.CENTER
      layoutParams = LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.WRAP_CONTENT,
        ViewGroup.LayoutParams.WRAP_CONTENT
      )
    }
    emptyContainer.addView(emptyIcon)
    emptyContainer.addView(emptyTitle)
    emptyContainer.addView(emptyDetail)

    contentFrame.addView(swipeRefresh)
    contentFrame.addView(emptyContainer)

    rootView.addView(toolbarView)
    rootView.addView(topDivider)
    rootView.addView(contentFrame)

    applyTheme()
    showHistory(KeyboardStorage.readHistory(this))
    return rootView
  }

  override fun onStartInputView(info: EditorInfo?, restarting: Boolean) {
    super.onStartInputView(info, restarting)
    loadLanguage()
    if (!::rootView.isInitialized) return
    globeButton.contentDescription = keyboardText(R.string.tz_switch_keyboard_short)
    transferButton.contentDescription = keyboardText(R.string.tz_open_transfer)
    refreshButton.contentDescription = keyboardText(R.string.tz_refresh_now)
    deleteButton.contentDescription = keyboardText(R.string.tz_delete)
    palette = KeyboardPalette.forConfig(resources.configuration)
    applyTheme()
    refreshStatus = null
    clearTempStatus()
    showHistory(KeyboardStorage.readHistory(this))
    recyclerView.scrollToPosition(0)
    refreshHistory(manual = false)
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    palette = KeyboardPalette.forConfig(newConfig)
    if (::rootView.isInitialized) {
      applyTheme()
      adapter.notifyDataSetChanged()
    }
  }

  override fun onFinishInputView(finishingInput: Boolean) {
    super.onFinishInputView(finishingInput)
    cancelTransientWork()
  }

  override fun onLowMemory() {
    super.onLowMemory()
    thumbnailCache.evictAll()
  }

  @Suppress("DEPRECATION")
  override fun onTrimMemory(level: Int) {
    super.onTrimMemory(level)
    if (level >= TRIM_MEMORY_MODERATE) {
      thumbnailCache.evictAll()
    }
  }

  override fun onDestroy() {
    cancelTransientWork()
    thumbnailCache.evictAll()
    serviceScope.cancel()
    super.onDestroy()
  }

  private fun cancelTransientWork() {
    refreshJob?.cancel()
    refreshJob = null
    actionJob?.cancel()
    actionJob = null
    statusResetJob?.cancel()
    statusResetJob = null
    autoSwitchJob?.cancel()
    autoSwitchJob = null
    for (job in thumbnailJobs.values) job.cancel()
    thumbnailJobs.clear()
    pendingThumbnails.clear()
    stopDeleting()
    if (::swipeRefresh.isInitialized) swipeRefresh.isRefreshing = false
    if (::refreshSpinner.isInitialized) setRefreshLoading(false)
  }

  private fun applyTheme() {
    rootView.setBackgroundColor(palette.background)
    topDivider.setBackgroundColor(palette.line)
    dividerDecoration.color = palette.line

    val primaryTint = ColorStateList.valueOf(palette.textPrimary)
    for (btn in listOf(globeButton, transferButton, refreshButton, deleteButton)) {
      btn.imageTintList = primaryTint
      btn.background = createBorderlessRipple(palette.ripple)
    }
    refreshSpinner.indeterminateTintList = ColorStateList.valueOf(palette.textSecondary)

    swipeRefresh.setColorSchemeColors(palette.accent)
    swipeRefresh.setProgressBackgroundColorSchemeColor(
      if (palette.isDark) Color.parseColor("#2C2C30") else Color.WHITE
    )

    emptyIcon.imageTintList = ColorStateList.valueOf(palette.textSecondary)
    emptyTitle.setTextColor(palette.textPrimary)
    emptyDetail.setTextColor(palette.textSecondary)

    window?.window?.let { win ->
      if (Build.VERSION.SDK_INT < 35) {
        @Suppress("DEPRECATION")
        win.navigationBarColor = palette.background
      }
      WindowInsetsControllerCompat(win, win.decorView).isAppearanceLightNavigationBars = !palette.isDark
    }
    updateStatusLabel()
  }

  private fun createToolbarButton(iconRes: Int, description: String, widthPx: Int): ImageButton {
    return ImageButton(this).apply {
      setImageResource(iconRes)
      scaleType = ImageView.ScaleType.CENTER_INSIDE
      contentDescription = description
      setPadding(dp(9), dp(9), dp(9), dp(9))
      layoutParams = LinearLayout.LayoutParams(widthPx, dp(38))
    }
  }

  private fun createBorderlessRipple(rippleColor: Int): RippleDrawable {
    return RippleDrawable(
      ColorStateList.valueOf(rippleColor),
      null,
      GradientDrawable().apply {
        shape = GradientDrawable.OVAL
        setColor(Color.WHITE)
      }
    )
  }

  private fun createRowRipple(rippleColor: Int): RippleDrawable {
    return RippleDrawable(
      ColorStateList.valueOf(rippleColor),
      null,
      ColorDrawable(Color.WHITE)
    )
  }

  private fun setRefreshLoading(loading: Boolean) {
    refreshButton.visibility = if (loading) View.INVISIBLE else View.VISIBLE
    refreshButton.isEnabled = !loading
    refreshSpinner.visibility = if (loading) View.VISIBLE else View.GONE
  }

  private fun switchToPreviousOrPickIme() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      if (switchToPreviousInputMethod()) return
      if (switchToNextInputMethod(false)) return
    }
    showImePicker()
  }

  private fun scheduleAutoSwitchBack() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return
    if (!KeyboardStorage.isAutoSwitchBackEnabled(this)) return
    autoSwitchJob?.cancel()
    autoSwitchJob = serviceScope.launch {
      delay(160L)
      if (!switchToPreviousInputMethod()) {
        switchToNextInputMethod(false)
      }
      autoSwitchJob = null
    }
  }

  private fun showImePicker() {
    val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
    imm?.showInputMethodPicker()
  }

  private fun openTransferScreen() {
    try {
      val intent = Intent(Intent.ACTION_VIEW, Uri.parse("tiez://scanner")).apply {
        setPackage(packageName)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
      }
      startActivity(intent)
      requestHideSelf(0)
    } catch (_: Throwable) {
      showTemporaryStatus(keyboardText(R.string.tz_can_t_open_tiez), palette.textSecondary)
    }
  }

  private fun startDeleting() {
    deleteHeld = true
    deleteTicks = 0
    deleteOnce()
    scheduleDelete(450L)
  }

  private fun scheduleDelete(delayMs: Long) {
    deleteRunnable?.let { mainHandler.removeCallbacks(it) }
    val next = Runnable {
      if (!deleteHeld) return@Runnable
      deleteOnce()
      deleteTicks += 1
      val nextInterval = if (deleteTicks >= 8) 50L else 100L
      scheduleDelete(nextInterval)
    }
    deleteRunnable = next
    mainHandler.postDelayed(next, delayMs)
  }

  private fun deleteOnce() {
    hapticKey(deleteButton)
    sendDownUpKeyEvents(KeyEvent.KEYCODE_DEL)
  }

  private fun stopDeleting() {
    deleteHeld = false
    deleteRunnable?.let { mainHandler.removeCallbacks(it) }
    deleteRunnable = null
  }

  private fun showHistory(history: KeyboardHistory?) {
    val remote = history?.let { KeyboardStorage.readRemoteCache(this, it) }
    items = remote?.items ?: history?.items ?: emptyList()
    updatedAt = remote?.fetchedAt ?: history?.updatedAt

    if (items.isEmpty()) {
      emptyContainer.visibility = View.VISIBLE
      recyclerView.visibility = View.INVISIBLE
      when {
        history == null -> showEmpty(
          R.drawable.ic_tz_keyboard,
          keyboardText(R.string.tz_keyboard_history_is_off),
          keyboardText(R.string.tz_enable_it_in_tiez_settings_keyboards)
        )
        history.connectionID == null -> showEmpty(
          R.drawable.ic_tz_refresh,
          keyboardText(R.string.tz_no_clips_yet),
          keyboardText(R.string.tz_enable_auto_refresh_in_tiez_or)
        )
        refreshStatus != null && refreshStatus != keyboardText(R.string.tz_syncing) -> showEmpty(
          R.drawable.ic_tz_wifi_off,
          keyboardText(R.string.tz_can_t_reach_webdav),
          keyboardText(R.string.tz_check_your_network_then_tap_refresh)
        )
        else -> showEmpty(
          R.drawable.ic_tz_clipboard,
          keyboardText(R.string.tz_no_synced_clips_yet),
          keyboardText(R.string.tz_clips_from_your_computer_will_appear)
        )
      }
    } else {
      emptyContainer.visibility = View.GONE
      recyclerView.visibility = View.VISIBLE
    }

    swipeRefresh.isEnabled = history?.connectionID != null
    adapter.notifyDataSetChanged()
    updateStatusLabel()
  }

  private fun showEmpty(iconRes: Int, title: String, detail: String) {
    emptyIcon.setImageResource(iconRes)
    emptyTitle.text = title
    emptyDetail.text = detail
  }

  private fun refreshNow() {
    refreshGeneration += 1
    refreshJob?.cancel()
    refreshJob = null
    refreshHistory(manual = true)
  }

  private fun refreshHistory(manual: Boolean) {
    if (refreshJob != null) return
    if (actionJob == null) clearTempStatus()
    val storedHistory = KeyboardStorage.readHistory(this)
    if (storedHistory == null || storedHistory.connectionID == null) {
      swipeRefresh.isRefreshing = false
      setRefreshLoading(false)
      refreshStatus = null
      if (manual) {
        showTemporaryStatus(keyboardText(R.string.tz_enable_auto_refresh_short), palette.textSecondary)
      }
      showHistory(storedHistory)
      return
    }

    refreshStatus = keyboardText(R.string.tz_syncing)
    setRefreshLoading(true)
    updateStatusLabel()
    val generation = refreshGeneration

    refreshJob = serviceScope.launch {
      var succeeded = false
      try {
        val connection = withContext(Dispatchers.IO) {
          KeyboardConnectionStore.read(this@TieZKeyboardService)
        } ?: throw KeyboardWebDAVException.IncompleteSync()

        val cached = if (manual) null else withContext(Dispatchers.IO) {
          KeyboardStorage.readRemoteCache(this@TieZKeyboardService, storedHistory)
        }
        val client = KeyboardWebDAVClient(connection)
        val result = client.fetch(storedHistory, cached)

        withContext(Dispatchers.IO) {
          val current = KeyboardStorage.readHistory(this@TieZKeyboardService)
          if (current != null &&
            current.revision == result.revision &&
            current.connectionID == result.connectionID &&
            result.fetchedAt != cached?.fetchedAt
          ) {
            KeyboardStorage.writeRemoteCache(this@TieZKeyboardService, result)
          }
        }
        refreshStatus = null
        succeeded = true
      } catch (e: CancellationException) {
        throw e
      } catch (_: Throwable) {
        refreshStatus = keyboardText(R.string.tz_sync_failed)
      } finally {
        if (generation == refreshGeneration) {
          refreshJob = null
          setRefreshLoading(false)
          swipeRefresh.isRefreshing = false
          showHistory(KeyboardStorage.readHistory(this@TieZKeyboardService))
          if (succeeded && manual) {
            showTemporaryStatus(keyboardText(R.string.tz_synced), palette.success, 1_200L)
          }
        }
      }
    }
  }

  private fun onItemClicked(item: KeyboardClipboardItem, anchorView: View) {
    actionJob?.cancel()
    actionJob = null
    autoSwitchJob?.cancel()
    autoSwitchJob = null
    clearTempStatus()

    val history = KeyboardStorage.readHistory(this)
    if (history == null || !containsItem(item, history)) {
      showHistory(history)
      return
    }

    if (item.kind != KeyboardItemKind.IMAGE && item.text.isNotEmpty()) {
      val ic = currentInputConnection
      if (ic != null) {
        ic.commitText(item.text, 1)
        hapticSuccess(anchorView)
        showTemporaryStatus(keyboardText(R.string.tz_inserted), palette.success, 1_100L)
        scheduleAutoSwitchBack()
      } else {
        copyPlainTextFallback(item.text, anchorView)
      }
    } else {
      handleMediaOrRichItem(item, history, anchorView)
    }
  }

  private fun copyPlainTextFallback(text: String, anchorView: View) {
    val cm = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
    cm?.setPrimaryClip(ClipData.newPlainText("TieZ", text))
    hapticSuccess(anchorView)
    showTemporaryStatus(keyboardText(R.string.tz_copied_paste_now), palette.accent, 2_200L)
  }

  private fun containsItem(item: KeyboardClipboardItem, history: KeyboardHistory): Boolean {
    return KeyboardStorage.effectiveItems(this, history).contains(item)
  }

  private fun handleMediaOrRichItem(
    item: KeyboardClipboardItem,
    history: KeyboardHistory,
    anchorView: View
  ) {
    val inline = if (item.kind == KeyboardItemKind.IMAGE) item.image else item.html
    val needsNetwork = if (item.kind == KeyboardItemKind.IMAGE) {
      inline == null
    } else {
      !item.contentBlobHash.isNullOrEmpty() || inline == null
    }
    if (needsNetwork && history.connectionID == null) {
      showTemporaryStatus(keyboardText(R.string.tz_enable_auto_refresh_short), palette.textSecondary)
      return
    }

    tempStatus = if (item.kind == KeyboardItemKind.IMAGE) keyboardText(R.string.tz_preparing_image) else keyboardText(R.string.tz_preparing)
    tempStatusColor = palette.textSecondary
    updateStatusLabel()

    actionJob = serviceScope.launch {
      try {
        if (item.kind == KeyboardItemKind.IMAGE) {
          val content: ByteArray = if (inline != null) {
            inline.toByteArray(Charsets.UTF_8)
          } else {
            val conn = withContext(Dispatchers.IO) {
              KeyboardConnectionStore.read(this@TieZKeyboardService)
            }
            if (conn == null || conn.id != history.connectionID) {
              throw KeyboardWebDAVException.IncompleteSync()
            }
            KeyboardWebDAVClient(conn).fetchAsset(item)
          }

          val current = KeyboardStorage.readHistory(this@TieZKeyboardService)
          if (current == null || current.revision != history.revision || !containsItem(item, current)) {
            showTemporaryStatus(keyboardText(R.string.tz_clips_updated), palette.textSecondary)
            showHistory(current)
            return@launch
          }

          val prepared = withContext(Dispatchers.IO) {
            KeyboardMediaHelper.writeTempImageForShare(this@TieZKeyboardService, content)
          }
          val committed = tryCommitImageToEditor(prepared)
          if (committed) {
            hapticSuccess(anchorView)
            showTemporaryStatus(keyboardText(R.string.tz_image_sent), palette.success, 1_500L)
            scheduleAutoSwitchBack()
          } else {
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
            cm?.setPrimaryClip(ClipData.newUri(contentResolver, "TieZ", prepared.uri))
            hapticSuccess(anchorView)
            showTemporaryStatus(keyboardText(R.string.tz_image_copied_paste_now), palette.accent, 2_400L)
          }
          return@launch
        }

        // Long plain text or rich text: prefer fetching the raw `content` blob so
        // source code / long text stays exact, falling back to inline/blob HTML.
        var plainText = item.text
        var html: String? = item.html
        if (!item.contentBlobHash.isNullOrEmpty()) {
          val conn = withContext(Dispatchers.IO) {
            KeyboardConnectionStore.read(this@TieZKeyboardService)
          }
          if (conn == null || conn.id != history.connectionID) {
            throw KeyboardWebDAVException.IncompleteSync()
          }
          plainText = KeyboardWebDAVClient(conn).fetchContentText(item.contentBlobHash)
        } else if (html == null) {
          val conn = withContext(Dispatchers.IO) {
            KeyboardConnectionStore.read(this@TieZKeyboardService)
          }
          if (conn == null || conn.id != history.connectionID) {
            throw KeyboardWebDAVException.IncompleteSync()
          }
          val htmlBytes = KeyboardWebDAVClient(conn).fetchAsset(item)
          if (htmlBytes.size > KeyboardLimits.HTML_LIMIT) {
            throw KeyboardWebDAVException.AssetTooLarge()
          }
          html = String(htmlBytes, Charsets.UTF_8)
        }

        val current = KeyboardStorage.readHistory(this@TieZKeyboardService)
        if (current == null || current.revision != history.revision || !containsItem(item, current)) {
          showTemporaryStatus(keyboardText(R.string.tz_clips_updated), palette.textSecondary)
          showHistory(current)
          return@launch
        }

        if (plainText.isEmpty() && !html.isNullOrBlank()) {
          plainText = HtmlCompat.fromHtml(html, HtmlCompat.FROM_HTML_MODE_LEGACY).toString().trim()
        }
        if (plainText.isEmpty() && html.isNullOrBlank()) {
          throw KeyboardWebDAVException.IncompleteSync()
        }

        val cm = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
        if (!html.isNullOrBlank()) {
          cm?.setPrimaryClip(ClipData.newHtmlText("TieZ", plainText, html))
        } else {
          cm?.setPrimaryClip(ClipData.newPlainText("TieZ", plainText))
        }

        val ic = currentInputConnection
        val pasted = ic != null && try {
          ic.performContextMenuAction(android.R.id.paste)
        } catch (_: Throwable) {
          false
        }
        val inserted = pasted || (
          ic != null &&
            plainText.isNotEmpty() &&
            plainText.length <= KeyboardLimits.DIRECT_COMMIT_LIMIT &&
            try {
              ic.commitText(plainText, 1)
            } catch (_: Throwable) {
              false
            }
          )

        hapticSuccess(anchorView)
        if (inserted) {
          showTemporaryStatus(keyboardText(R.string.tz_inserted), palette.success, 1_100L)
          scheduleAutoSwitchBack()
        } else {
          showTemporaryStatus(keyboardText(R.string.tz_copied_paste_now), palette.accent, 2_400L)
        }
      } catch (e: CancellationException) {
        throw e
      } catch (_: KeyboardWebDAVException.AssetTooLarge) {
        showTemporaryStatus(keyboardText(R.string.tz_too_large), palette.textSecondary)
      } catch (_: Throwable) {
        showTemporaryStatus(keyboardText(R.string.tz_insert_failed), palette.textSecondary)
      } finally {
        actionJob = null
      }
    }
  }

  private fun tryCommitImageToEditor(prepared: PreparedKeyboardImage): Boolean {
    val ic = currentInputConnection ?: return false
    val editorInfo = currentInputEditorInfo ?: return false
    if (!editorAcceptsMimeType(editorInfo, prepared.mimeType)) return false

    val desc = ClipDescription(keyboardText(R.string.tz_tiez_image), arrayOf(prepared.mimeType))
    val contentInfo = InputContentInfoCompat(prepared.uri, desc, null)
    val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N_MR1) {
      InputConnectionCompat.INPUT_CONTENT_GRANT_READ_URI_PERMISSION
    } else {
      val targetPkg = editorInfo.packageName
      if (!targetPkg.isNullOrEmpty()) {
        try {
          grantUriPermission(targetPkg, prepared.uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        } catch (_: Throwable) {
          return false
        }
      }
      0
    }
    return try {
      InputConnectionCompat.commitContent(ic, editorInfo, contentInfo, flags, null)
    } catch (_: Throwable) {
      false
    }
  }

  private fun editorAcceptsMimeType(editorInfo: EditorInfo, mimeType: String): Boolean {
    val accepted = EditorInfoCompat.getContentMimeTypes(editorInfo)
    if (accepted.isEmpty()) return false
    for (pattern in accepted) {
      if (ClipDescription.compareMimeTypes(mimeType, pattern)) return true
    }
    return false
  }

  private fun clearTempStatus() {
    statusResetJob?.cancel()
    statusResetJob = null
    tempStatus = null
    tempStatusColor = null
  }

  private fun showTemporaryStatus(message: String, color: Int, durationMs: Long = 1_400L) {
    statusResetJob?.cancel()
    tempStatus = message
    tempStatusColor = color
    updateStatusLabel()
    statusResetJob = serviceScope.launch {
      delay(durationMs)
      tempStatus = null
      tempStatusColor = null
      updateStatusLabel()
    }
  }

  private fun updateStatusLabel() {
    if (!::statusView.isInitialized) return
    when {
      tempStatus != null -> {
        statusView.text = tempStatus
        statusView.setTextColor(tempStatusColor ?: palette.textSecondary)
      }
      refreshStatus != null -> {
        statusView.text = refreshStatus
        statusView.setTextColor(palette.textSecondary)
      }
      updatedAt != null -> {
        statusView.text = formatRelativeTime(updatedAt!!)
        statusView.setTextColor(palette.textSecondary)
      }
      else -> {
        statusView.text = "TieZ"
        statusView.setTextColor(palette.textMuted)
      }
    }
  }

  private fun thumbnailKey(item: KeyboardClipboardItem): String? {
    val src = item.image ?: return null
    if (!src.contains(',')) return null
    return item.blobHash ?: src.take(96)
  }

  private fun loadThumbnailAsync(item: KeyboardClipboardItem) {
    val src = item.image ?: return
    val key = thumbnailKey(item) ?: return
    if (thumbnailCache.get(key) != null || pendingThumbnails.contains(key)) return

    pendingThumbnails.add(key)
    thumbnailJobs[key] = serviceScope.launch {
      val decoded = withContext(Dispatchers.Default) {
        KeyboardMediaHelper.decodeThumbnailFromDataUrl(src, 120)
      }
      pendingThumbnails.remove(key)
      thumbnailJobs.remove(key)
      if (decoded == null) return@launch
      thumbnailCache.put(key, decoded)
      for (i in items.indices) {
        if (thumbnailKey(items[i]) == key) {
          adapter.notifyItemChanged(i)
        }
      }
    }
  }

  private fun hapticKey(view: View) {
    view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
  }

  private fun hapticSuccess(view: View) {
    val constant = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      HapticFeedbackConstants.CONFIRM
    } else {
      HapticFeedbackConstants.KEYBOARD_TAP
    }
    view.performHapticFeedback(constant)
  }

  private fun dp(value: Int): Int =
    (value * resources.displayMetrics.density + 0.5f).toInt()

  private inner class HistoryAdapter : RecyclerView.Adapter<HistoryViewHolder>() {
    override fun getItemCount(): Int = items.size

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): HistoryViewHolder {
      val row = LinearLayout(parent.context).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        setPadding(dp(16), dp(10), dp(16), dp(10))
        isClickable = true
        isFocusable = true
        layoutParams = RecyclerView.LayoutParams(
          ViewGroup.LayoutParams.MATCH_PARENT,
          ViewGroup.LayoutParams.WRAP_CONTENT
        )
      }

      val textCol = LinearLayout(parent.context).apply {
        orientation = LinearLayout.VERTICAL
        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
      }

      val titleView = TextView(parent.context).apply {
        maxLines = 2
        ellipsize = TextUtils.TruncateAt.END
        layoutParams = LinearLayout.LayoutParams(
          ViewGroup.LayoutParams.MATCH_PARENT,
          ViewGroup.LayoutParams.WRAP_CONTENT
        )
      }

      val metaView = TextView(parent.context).apply {
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
        maxLines = 1
        ellipsize = TextUtils.TruncateAt.END
        layoutParams = LinearLayout.LayoutParams(
          ViewGroup.LayoutParams.MATCH_PARENT,
          ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply {
          topMargin = dp(3)
        }
      }

      textCol.addView(titleView)
      textCol.addView(metaView)

      val mediaSlot = FrameLayout(parent.context).apply {
        layoutParams = LinearLayout.LayoutParams(dp(40), dp(40)).apply {
          marginStart = dp(12)
        }
        visibility = View.GONE
        clipToOutline = true
        outlineProvider = object : ViewOutlineProvider() {
          override fun getOutline(view: View, outline: Outline) {
            outline.setRoundRect(0, 0, view.width, view.height, dp(6).toFloat())
          }
        }
      }

      val thumbView = ImageView(parent.context).apply {
        scaleType = ImageView.ScaleType.CENTER_CROP
        layoutParams = FrameLayout.LayoutParams(
          FrameLayout.LayoutParams.MATCH_PARENT,
          FrameLayout.LayoutParams.MATCH_PARENT
        )
      }

      val placeholder = FrameLayout(parent.context).apply {
        layoutParams = FrameLayout.LayoutParams(
          FrameLayout.LayoutParams.MATCH_PARENT,
          FrameLayout.LayoutParams.MATCH_PARENT
        )
      }
      val photoIcon = ImageView(parent.context).apply {
        setImageResource(R.drawable.ic_tz_photo)
        scaleType = ImageView.ScaleType.FIT_CENTER
        layoutParams = FrameLayout.LayoutParams(dp(18), dp(18), Gravity.CENTER)
      }
      placeholder.addView(photoIcon)

      mediaSlot.addView(placeholder)
      mediaSlot.addView(thumbView)

      row.addView(textCol)
      row.addView(mediaSlot)

      return HistoryViewHolder(row, titleView, metaView, mediaSlot, thumbView, placeholder, photoIcon)
    }

    override fun onBindViewHolder(holder: HistoryViewHolder, position: Int) {
      val item = items[position]
      holder.row.background = createRowRipple(palette.ripple)
      holder.titleView.setTextColor(palette.textPrimary)
      holder.metaView.setTextColor(palette.textSecondary)
      holder.placeholder.setBackgroundColor(palette.fill)
      holder.photoIcon.imageTintList = ColorStateList.valueOf(palette.textSecondary)

      val timeLabel = item.timestamp?.let { formatRelativeTime(it.toLong()) }
      val pinLabel = if (item.isPinned) keyboardText(R.string.tz_pinned) else null
      val displaySource = item.text.ifBlank { item.preview.orEmpty() }
      val preview = displaySource.take(200)
        .replace("\r\n", " ")
        .replace("\n", " ")
        .trim()
      val looksLikeCode = item.kind == KeyboardItemKind.TEXT && CODE_REGEX.containsMatchIn(preview)

      if (looksLikeCode) {
        holder.titleView.typeface = Typeface.MONOSPACE
        holder.titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f)
      } else {
        holder.titleView.typeface = Typeface.DEFAULT
        holder.titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
      }

      when (item.kind) {
        KeyboardItemKind.IMAGE -> {
          holder.titleView.text = keyboardText(R.string.tz_image)
          holder.metaView.text = listOfNotNull(pinLabel, keyboardText(R.string.tz_tap_to_send_or_copy), timeLabel).joinToString(" · ")
          holder.metaView.visibility = View.VISIBLE
          holder.mediaSlot.visibility = View.VISIBLE

          val cached = thumbnailKey(item)?.let { thumbnailCache.get(it) }
          if (cached != null) {
            holder.thumbView.setImageBitmap(cached)
            holder.thumbView.visibility = View.VISIBLE
            holder.placeholder.visibility = View.GONE
          } else {
            holder.thumbView.setImageDrawable(null)
            holder.thumbView.visibility = View.GONE
            holder.placeholder.visibility = View.VISIBLE
            loadThumbnailAsync(item)
          }
        }
        KeyboardItemKind.TEXT, KeyboardItemKind.RICH_TEXT -> {
          holder.mediaSlot.visibility = View.GONE
          holder.titleView.text = preview.ifEmpty { keyboardText(R.string.tz_formatted_content) }
          val tag = when {
            item.text.isEmpty() && item.kind == KeyboardItemKind.RICH_TEXT -> keyboardText(R.string.tz_long_rich_text)
            item.text.isEmpty() -> keyboardText(R.string.tz_long_text)
            looksLikeCode -> keyboardText(R.string.tz_code)
            item.kind == KeyboardItemKind.RICH_TEXT -> keyboardText(R.string.tz_rich_text)
            else -> null
          }
          val meta = listOfNotNull(pinLabel, tag, timeLabel).joinToString(" · ")
          holder.metaView.text = meta
          holder.metaView.visibility = if (meta.isEmpty()) View.GONE else View.VISIBLE
        }
      }

      holder.row.setOnClickListener {
        onItemClicked(item, it)
      }
    }
  }

  private class HistoryViewHolder(
    val row: LinearLayout,
    val titleView: TextView,
    val metaView: TextView,
    val mediaSlot: FrameLayout,
    val thumbView: ImageView,
    val placeholder: FrameLayout,
    val photoIcon: ImageView
  ) : RecyclerView.ViewHolder(row)

  private class HairlineDividerDecoration(
    private val insetPx: Int,
    strokePx: Float
  ) : RecyclerView.ItemDecoration() {
    private val paint = Paint().apply {
      strokeWidth = strokePx
    }
    var color: Int
      get() = paint.color
      set(value) {
        paint.color = value
      }

    override fun onDrawOver(c: Canvas, parent: RecyclerView, state: RecyclerView.State) {
      val childCount = parent.childCount
      if (childCount <= 1) return
      val left = insetPx.toFloat()
      val right = (parent.width - insetPx).toFloat()
      for (i in 0 until childCount - 1) {
        val child = parent.getChildAt(i)
        val y = child.bottom.toFloat()
        c.drawLine(left, y, right, y, paint)
      }
    }
  }

  companion object {
    private val CODE_REGEX = Regex("""^\s*[$>#]|[{};]|^\s*(npm|git|cd|sudo) """)

  }

  private fun formatRelativeTime(timestampMs: Long, nowMs: Long = System.currentTimeMillis()): String {
      val diffSec = (nowMs - timestampMs) / 1000L
      return when {
        diffSec < 60L -> keyboardText(R.string.tz_just_now)
        diffSec < 3_600L -> keyboardText(R.string.tz_minutes, diffSec / 60L)
        diffSec < 86_400L -> keyboardText(R.string.tz_hours, diffSec / 3_600L)
        diffSec < 172_800L -> keyboardText(R.string.tz_yesterday)
        diffSec < 604_800L -> keyboardText(R.string.tz_days, diffSec / 86_400L)
        else -> SimpleDateFormat(keyboardText(R.string.tz_date), strings.resources.configuration.locales[0]).format(Date(timestampMs))
      }
    }
}
