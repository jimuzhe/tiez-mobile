package com.jimuzhe.tiez.sms

import android.content.Context
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject

/** The user's additions to the built-in rules. */
data class CodeRules(
  /** Extra words that mark a message as carrying a code, e.g. "取件码". */
  val keywords: List<String> = emptyList(),
  /** Tried before the built-in rules; sends group 1 if it has one, else the whole match. */
  val pattern: String = "",
) {
  fun normalized() = CodeRules(
    keywords = keywords.map { it.trim() }.filter { it.isNotEmpty() && it.length <= MAX_KEYWORD_LENGTH }
      .distinctBy { it.lowercase() }.take(MAX_KEYWORDS),
    pattern = pattern.trim(),
  )

  companion object {
    const val MAX_KEYWORDS = 20
    const val MAX_KEYWORD_LENGTH = 20
    const val MAX_PATTERN_LENGTH = 300
  }
}

/**
 * Picks the verification code out of an SMS. Only the code is forwarded, never the rest of
 * the message.
 *
 * Built in: a run of 4–8 digits, standing alone, nearest a word that says there is a code.
 * The user can add words, and a regex that is tried first.
 */
object SmsCode {
  /** Longer than any code; a match this long is more likely the whole message. */
  const val MAX_CODE_LENGTH = 64
  /** A user regex that takes longer than this on one SMS is abandoned. */
  private const val PATTERN_BUDGET_MS = 200L

  // Not next to letters or digits, and not one part of a phone number, amount or date ("400-820-8820", "1234.56").
  private val candidate = Regex("""(?<![0-9A-Za-z])(?<![0-9][.\-/])[0-9]{4,8}(?![0-9A-Za-z])(?![.\-/][0-9])""")
  private val keyword = Regex(
    """验证码|校验码|动态码|动态密码|确认码|驗證碼|校驗碼|動態碼|動態密碼|確認碼|(?<![A-Za-z])(?:verification|code|otp|passcode)(?![A-Za-z])""",
    RegexOption.IGNORE_CASE,
  )

  fun extract(body: String, rules: CodeRules = CodeRules()): String? {
    if (rules.pattern.isNotEmpty()) {
      try {
        custom(body, compile(rules.pattern))?.let { return it }
      } catch (error: IllegalArgumentException) {
        Log.w("TieZSmsRelay", "custom pattern skipped: ${error.message}")
      }
    }
    return builtIn(body, rules.keywords)
  }

  /** Throws IllegalArgumentException (with the reason) when the pattern isn't a valid regex. */
  fun compile(pattern: String): Regex {
    require(pattern.length <= CodeRules.MAX_PATTERN_LENGTH) { "pattern too long" }
    return Regex(pattern)
  }

  private fun custom(body: String, regex: Regex): String? {
    val match = try {
      regex.find(Budgeted(body, System.nanoTime() + PATTERN_BUDGET_MS * 1_000_000))
    } catch (_: PatternTimeout) {
      Log.w("TieZSmsRelay", "custom pattern took too long")
      null
    } ?: return null
    val value = (match.groups.drop(1).firstOrNull()?.value ?: match.value).trim()
    return value.takeIf { it.isNotEmpty() && it.length <= MAX_CODE_LENGTH }
  }

  private fun builtIn(body: String, extraKeywords: List<String>): String? {
    val keywords = keyword.findAll(body).map { it.range }.toMutableList()
    extraKeywords.forEach { word ->
      var from = body.indexOf(word, ignoreCase = true)
      while (from >= 0) {
        keywords += from until from + word.length
        from = body.indexOf(word, from + word.length, ignoreCase = true)
      }
    }
    if (keywords.isEmpty()) return null
    return candidate.findAll(body)
      .minWithOrNull(
        compareBy<MatchResult> { match -> keywords.minOf { gap(it, match.range) } }
          // On a tie, the code after the keyword ("验证码 1234") beats the one before it.
          .thenBy { match -> if (keywords.any { it.last < match.range.first }) 0 else 1 }
          .thenBy { it.range.first }
      )
      ?.value
  }

  private fun gap(a: IntRange, b: IntRange) = when {
    a.last < b.first -> b.first - a.last - 1
    b.last < a.first -> a.first - b.last - 1
    else -> 0
  }

  private class PatternTimeout : RuntimeException()

  /** Lets a runaway regex (catastrophic backtracking) fail instead of hanging the receiver. */
  private class Budgeted(private val text: CharSequence, private val deadline: Long) : CharSequence {
    override val length get() = text.length
    override fun get(index: Int): Char {
      if (System.nanoTime() > deadline) throw PatternTimeout()
      return text[index]
    }
    override fun subSequence(startIndex: Int, endIndex: Int): CharSequence =
      Budgeted(text.subSequence(startIndex, endIndex), deadline)
    override fun toString() = text.toString()
  }
}

object CodeRulesStore {
  private const val KEY = "codeRules"

  fun read(context: Context): CodeRules {
    val json = RelayConfigStore.prefs(context).getString(KEY, null) ?: return CodeRules()
    return try {
      val o = JSONObject(json)
      val words = o.optJSONArray("keywords") ?: JSONArray()
      CodeRules(List(words.length()) { words.getString(it) }, o.optString("pattern", ""))
    } catch (_: Exception) {
      CodeRules()
    }
  }

  fun write(context: Context, rules: CodeRules) {
    val json = JSONObject().put("keywords", JSONArray(rules.keywords)).put("pattern", rules.pattern)
    RelayConfigStore.prefs(context).edit().putString(KEY, json.toString()).apply()
  }
}
