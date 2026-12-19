package com.jimuzhe.tiez.sms

import android.content.Context
import android.util.Log
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

/** Sends a code now; if the network isn't there, keeps trying in the background for a while. */
object RelaySender {
  private const val TAG = "TieZSmsRelay"
  /** A code is worth little after this; past it the record shows as failed. */
  const val GIVE_UP_MS = 10 * 60 * 1000L
  /** Some ROMs deliver one SMS under two actions; the same text inside this window is sent once. */
  private const val DUPLICATE_MS = 60 * 1000L
  private const val KEY_LAST_HASH = "lastSmsHash"
  private const val KEY_LAST_AT = "lastSmsAt"

  /** True the first time this SMS text is seen within the duplicate window. */
  @Synchronized
  fun claim(context: Context, body: String, now: Long = System.currentTimeMillis()): Boolean {
    val hash = MessageDigest.getInstance("SHA-256").digest(body.toByteArray(Charsets.UTF_8))
      .joinToString("") { "%02x".format(it) }
    val prefs = RelayConfigStore.prefs(context)
    if (prefs.getString(KEY_LAST_HASH, null) == hash && now - prefs.getLong(KEY_LAST_AT, 0) in 0 until DUPLICATE_MS) {
      return false
    }
    prefs.edit().putString(KEY_LAST_HASH, hash).putLong(KEY_LAST_AT, now).commit()
    return true
  }

  /** Called from the receiver's background thread, inside the broadcast's time budget. */
  fun sendOrQueue(context: Context, code: String, receivedAt: Long) {
    when (val outcome = attempt(context, code, timeoutMs = 8_000)) {
      Outcome.SENT -> UploadLog.append(context, code, sent = true, createdAt = receivedAt)
      Outcome.RETRY -> queue(context, code, receivedAt)
      Outcome.FAILED -> UploadLog.append(context, code, sent = false, createdAt = receivedAt)
    }
  }

  internal enum class Outcome { SENT, RETRY, FAILED }

  internal fun attempt(context: Context, code: String, timeoutMs: Long): Outcome {
    val config = RelayConfigStore.read(context)
    if (config == null) {
      Log.w(TAG, "no relay config")
      return Outcome.FAILED
    }
    return try {
      MiniMqtt.publish(listOf(MqttMessage.payload(code, config.e2eKey, config.deviceName)), config, timeoutMs)
      Outcome.SENT
    } catch (error: RelayException) {
      Log.w(TAG, "forward failed: ${error.message}")
      if (error.error.retryable) Outcome.RETRY else Outcome.FAILED
    } catch (error: Exception) {
      Log.w(TAG, "forward failed", error)
      Outcome.RETRY
    }
  }

  private fun queue(context: Context, code: String, receivedAt: Long) {
    val request = OneTimeWorkRequestBuilder<RetryWorker>()
      .setInputData(workDataOf(RetryWorker.CODE to code, RetryWorker.RECEIVED_AT to receivedAt))
      .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
      .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.SECONDS)
      .addTag(TAG)
      .build()
    WorkManager.getInstance(context).enqueue(request)
  }
}

/** A regular (not expedited) job: expedited work needs a foreground notification before Android 12. */
class RetryWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
  override fun doWork(): Result {
    val code = inputData.getString(CODE) ?: return Result.failure()
    val receivedAt = inputData.getLong(RECEIVED_AT, 0)
    val expired = { System.currentTimeMillis() - receivedAt > RelaySender.GIVE_UP_MS }
    if (expired()) return fail(code, receivedAt)
    return when (RelaySender.attempt(applicationContext, code, timeoutMs = 12_000)) {
      RelaySender.Outcome.SENT -> {
        UploadLog.append(applicationContext, code, sent = true, createdAt = receivedAt)
        Result.success()
      }
      RelaySender.Outcome.RETRY -> if (expired()) fail(code, receivedAt) else Result.retry()
      RelaySender.Outcome.FAILED -> fail(code, receivedAt)
    }
  }

  private fun fail(code: String, receivedAt: Long): Result {
    UploadLog.append(applicationContext, code, sent = false, createdAt = receivedAt)
    return Result.failure()
  }

  companion object {
    const val CODE = "code"
    const val RECEIVED_AT = "receivedAt"
  }
}
