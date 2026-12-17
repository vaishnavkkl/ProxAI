package expo.modules.finlifenative

import android.Manifest
import android.app.ActivityManager
import android.app.Application
import android.content.ComponentCallbacks2
import android.content.Context
import android.content.pm.PackageManager
import java.io.File
import android.os.Debug
import android.provider.CalendarContract
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.math.max

class FinlifeNativeModule : Module() {
  private var downloadContext: Context? = null
  private var chatOcrContext: Context? = null

  override fun definition() = ModuleDefinition {
    Name("FinlifeNative")

    AsyncFunction("cancelModelDownloads") {
      val context = appContextOrThrow().applicationContext
      downloadContext = context
      ModelDownloadCleanup.cancel(context)
    }

    OnDestroy {
      // A JS reload must not leave Android transferring files after its UI disappears.
      downloadContext?.let { context -> runCatching { ModelDownloadCleanup.cancel(context) } }
      chatOcrContext?.let { ChatOcrService.stop(it) }
    }

    AsyncFunction("getMemorySnapshot") {
      memorySnapshot()
    }

    AsyncFunction("releaseAppMemory") {
      releaseAppMemory()
    }

    AsyncFunction("getCalendarEvents") { startMillis: Double, endMillis: Double, limit: Double, account: String ->
      calendarEvents(startMillis.toLong(), endMillis.toLong(), limit.toInt().coerceIn(1, 250), account)
    }

    AsyncFunction("getCalendarAccounts") {
      calendarAccounts()
    }

    AsyncFunction("getImageFolders") {
      ScreenshotReader.folders(appContextOrThrow())
    }

    AsyncFunction("getScreenshotPage") { since: Double, until: Double, afterId: Double, folders: List<String> ->
      ScreenshotReader.list(appContextOrThrow(), since.toLong(), until.toLong(), afterId.toLong(), folders)
    }

    AsyncFunction("getScreenshotHash") { uri: String ->
      ScreenshotReader.hash(appContextOrThrow(), uri)
    }

    AsyncFunction("recognizeScreenshot") { uri: String ->
      ScreenshotReader.recognize(appContextOrThrow(), uri)
    }

    AsyncFunction("recognizeMalayalamScreenshot") { uri: String ->
      ScreenshotReader.recognize(appContextOrThrow(), uri, malayalam = true)
    }

    AsyncFunction("beginChatOcr") { promise: Promise ->
      val context = appContextOrThrow().applicationContext
      chatOcrContext = context
      ChatOcrService.start(context) { error ->
        if (error == null) promise.resolve()
        else promise.reject("CHAT_OCR_START", error.message, error)
      }
    }

    AsyncFunction("endChatOcr") {
      chatOcrContext?.let { ChatOcrService.stop(it) }
    }

    AsyncFunction("recognizeChatImage") { uri: String, malayalam: Boolean ->
      ScreenshotReader.recognize(appContextOrThrow(), uri, malayalam, compact = true)
    }

    AsyncFunction("saveGeneratedImage") { uri: String ->
      ScreenshotReader.saveGenerated(appContextOrThrow(), uri)
    }
  }

  private fun appContextOrThrow(): Context {
    return appContext.reactContext ?: throw IllegalStateException("React context lost")
  }

  private fun memorySnapshot(): Map<String, Double> {
    val context = appContextOrThrow()
    val manager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
    val info = ActivityManager.MemoryInfo()
    manager.getMemoryInfo(info)
    val runtime = Runtime.getRuntime()

    return mapOf(
      "totalBytes" to info.totalMem.toDouble(),
      "availBytes" to info.availMem.toDouble(),
      "nativeHeapBytes" to Debug.getNativeHeapAllocatedSize().toDouble(),
      "javaUsedBytes" to (runtime.totalMemory() - runtime.freeMemory()).toDouble(),
      "lowMemory" to if (info.lowMemory) 1.0 else 0.0,
      "thresholdBytes" to info.threshold.toDouble(),
      "clearedCacheBytes" to 0.0,
      "freedJavaBytes" to 0.0,
      "freedNativeBytes" to 0.0,
    )
  }

  /**
   * Drops caches and unused heap for this process only.
   * Does not stop other apps or their processes.
   */
  private fun releaseAppMemory(): Map<String, Double> {
    val context = appContextOrThrow()
    val before = memorySnapshot()
    val clearedCacheBytes = clearSafeAppCache(context).toDouble()
    hintThisProcessTrim(context)
    val runtime = Runtime.getRuntime()
    runtime.gc()
    System.runFinalization()
    runtime.gc()
    val after = memorySnapshot().toMutableMap()
    after["clearedCacheBytes"] = clearedCacheBytes
    after["freedJavaBytes"] = max(0.0, (before["javaUsedBytes"] ?: 0.0) - (after["javaUsedBytes"] ?: 0.0))
    after["freedNativeBytes"] = max(0.0, (before["nativeHeapBytes"] ?: 0.0) - (after["nativeHeapBytes"] ?: 0.0))
    return after
  }

  private fun hintThisProcessTrim(context: Context) {
    val level = ComponentCallbacks2.TRIM_MEMORY_RUNNING_MODERATE
    try {
      appContext.currentActivity?.onTrimMemory(level)
    } catch (_: Exception) {
      // Activity may already be gone.
    }
    try {
      (context.applicationContext as? Application)?.onTrimMemory(level)
    } catch (_: Exception) {
      // Application callback is best-effort.
    }
  }

  private fun clearSafeAppCache(context: Context): Long {
    var bytes = 0L
    listOfNotNull(context.cacheDir, context.externalCacheDir).forEach { root ->
      root.listFiles()?.forEach { child ->
        if (isSafeCacheName(child.name)) {
          bytes += wipeQuietly(child)
        }
      }
    }
    return bytes
  }

  private fun isSafeCacheName(name: String): Boolean {
    val lower = name.lowercase()
    return lower in SAFE_CACHE_NAMES ||
      lower.endsWith(".tmp") ||
      lower.endsWith(".png") ||
      lower.endsWith(".jpg") ||
      lower.endsWith(".jpeg") ||
      lower.endsWith(".webp") ||
      lower.endsWith(".bin")
  }

  private fun wipeQuietly(file: File): Long {
    var bytes = 0L
    if (!file.exists()) {
      return 0
    }
    if (file.isDirectory) {
      file.listFiles()?.forEach { bytes += wipeQuietly(it) }
    }
    val size = if (file.isFile) file.length() else 0L
    return if (file.delete()) bytes + size else bytes
  }

  companion object {
    private val SAFE_CACHE_NAMES = setOf(
      "image_cache",
      "image-cache",
      "expo-image",
      "imagepicker",
      "camera",
      "subscription-icons",
      "imagine",
      "http-cache",
      "http_cache",
      "okhttp",
      "okhttp-cache",
      "image_manager_disk_cache",
      "fresco_cache",
      "glide",
      "picasso-cache",
    )
  }

  private fun calendarAccounts(): List<String> {
    val context = try {
      appContextOrThrow()
    } catch (_: Exception) {
      return emptyList()
    }
    if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CALENDAR) !=
      PackageManager.PERMISSION_GRANTED
    ) {
      return emptyList()
    }
    val found = linkedSetOf<String>()
    val cursor =
      try {
        context.contentResolver.query(
          CalendarContract.Calendars.CONTENT_URI,
          arrayOf(CalendarContract.Calendars.ACCOUNT_NAME, CalendarContract.Calendars.ACCOUNT_TYPE),
          null,
          null,
          null,
        )
      } catch (_: Exception) {
        return emptyList()
      } ?: return emptyList()

    cursor.use {
      val nameIdx = it.getColumnIndex(CalendarContract.Calendars.ACCOUNT_NAME)
      val typeIdx = it.getColumnIndex(CalendarContract.Calendars.ACCOUNT_TYPE)
      while (it.moveToNext()) {
        val name = if (nameIdx >= 0) it.getString(nameIdx).orEmpty() else ""
        val type = if (typeIdx >= 0) it.getString(typeIdx).orEmpty() else ""
        if (name.isBlank()) {
          continue
        }
        if (type.contains("google", ignoreCase = true) || name.contains("@")) {
          found.add(name)
        }
      }
    }
    return found.toList()
  }

  private fun calendarEvents(startMillis: Long, endMillis: Long, limit: Int, account: String): List<Map<String, String>> {
    val context = try {
      appContextOrThrow()
    } catch (_: Exception) {
      return emptyList()
    }
    if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CALENDAR) !=
      PackageManager.PERMISSION_GRANTED
    ) {
      return emptyList()
    }

    val selection = StringBuilder(
      "${CalendarContract.Events.DTSTART} >= ? AND ${CalendarContract.Events.DTSTART} < ? AND ${CalendarContract.Events.DELETED} != 1",
    )
    val args = mutableListOf(startMillis.toString(), endMillis.toString())
    if (account.isNotBlank()) {
      selection.append(" AND ${CalendarContract.Events.ACCOUNT_NAME} = ?")
      args.add(account)
    }

    val rows = mutableListOf<Map<String, String>>()
    val cursor =
      try {
        context.contentResolver.query(
          CalendarContract.Events.CONTENT_URI,
          arrayOf(
            CalendarContract.Events._ID,
            CalendarContract.Events.TITLE,
            CalendarContract.Events.DESCRIPTION,
            CalendarContract.Events.EVENT_LOCATION,
            CalendarContract.Events.DTSTART,
            CalendarContract.Events.CALENDAR_DISPLAY_NAME,
            CalendarContract.Events.ACCOUNT_NAME,
          ),
          selection.toString(),
          args.toTypedArray(),
          "${CalendarContract.Events.DTSTART} ASC",
        )
      } catch (_: Exception) {
        return emptyList()
      } ?: return emptyList()

    cursor.use {
      val idIdx = it.getColumnIndex(CalendarContract.Events._ID)
      val titleIdx = it.getColumnIndex(CalendarContract.Events.TITLE)
      val notesIdx = it.getColumnIndex(CalendarContract.Events.DESCRIPTION)
      val locationIdx = it.getColumnIndex(CalendarContract.Events.EVENT_LOCATION)
      val startIdx = it.getColumnIndex(CalendarContract.Events.DTSTART)
      val calendarIdx = it.getColumnIndex(CalendarContract.Events.CALENDAR_DISPLAY_NAME)
      val accountIdx = it.getColumnIndex(CalendarContract.Events.ACCOUNT_NAME)
      while (it.moveToNext() && rows.size < limit) {
        val start = if (startIdx >= 0) it.getLong(startIdx) else 0L
        rows.add(
          mapOf(
            "id" to if (idIdx >= 0) (it.getString(idIdx) ?: "") else "",
            "title" to if (titleIdx >= 0) (it.getString(titleIdx) ?: "") else "",
            "notes" to if (notesIdx >= 0) (it.getString(notesIdx) ?: "") else "",
            "location" to if (locationIdx >= 0) (it.getString(locationIdx) ?: "") else "",
            "start" to start.toString(),
            "calendar" to if (calendarIdx >= 0) (it.getString(calendarIdx) ?: "") else "",
            "account" to if (accountIdx >= 0) (it.getString(accountIdx) ?: "") else "",
          ),
        )
      }
    }

    return rows
  }

}
