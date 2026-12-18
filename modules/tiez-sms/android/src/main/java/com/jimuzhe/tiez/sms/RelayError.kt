package com.jimuzhe.tiez.sms

/** Why a forward failed. Logged, never shown: the user sees only "上传失败" in the records list. */
enum class RelayError(val retryable: Boolean) {
  NO_CONFIG(false),
  INVALID_KEY(false),
  TOO_LARGE(false),
  REFUSED(false),
  UNTRUSTED_CERTIFICATE(false),
  TIMEOUT(true),
  NETWORK(true),
  CLOSED(true),
  PROTOCOL(true),
}

class RelayException(val error: RelayError, detail: String? = null, cause: Throwable? = null) :
  Exception(if (detail == null) error.name else "${error.name}: $detail", cause)
