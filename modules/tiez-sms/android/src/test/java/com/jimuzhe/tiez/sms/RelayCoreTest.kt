package com.jimuzhe.tiez.sms

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test

class RelayCoreTest {
  // Same vector as src/lib/e2eCore.ts produces for this key, nonce and plaintext.
  @Test fun sealMatchesTheJsImplementation() {
    val key = MqttSeal.key("AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8")!!
    val sealed = MqttSeal.seal("""{"msg":"hi"}""".toByteArray(), key, ByteArray(12) { 7 })
    assertEquals("tze1:VFpFMQcHBwcHBwcHBwcHBycS77ABpLnMRpRLmSeMWm0BOg2A4YfVgdt5cnM=", sealed)
  }

  @Test fun payloadNamesThePhoneOnlyWhenNamed() {
    val named = org.json.JSONObject(String(MqttMessage.payload("123456", "", " 工作机 ", nowMs = 1)))
    assertEquals("mobile", named.getString("sender"))
    assertEquals("工作机", named.getString("device"))
    val unnamed = org.json.JSONObject(String(MqttMessage.payload("123456", "", "  ", nowMs = 1)))
    assertEquals(false, unnamed.has("device"))
  }

  @Test fun relayConfigKeepsTheNameAndReadsOldCopies() {
    val json = """{"protocol":"wss://","host":"h","port":443,"topic":"t","e2eKey":""}"""
    assertEquals("", RelayConfig.fromJson(json).deviceName)
    val named = RelayConfig.fromJson(json).copy(deviceName = "工作机")
    assertEquals("工作机", RelayConfig.fromJson(named.toJson()).deviceName)
  }

  @Test fun keyAcceptsUrlSafePaddedAndRejectsWrongLength() {
    val standard = MqttSeal.key("AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=")!!
    val urlSafe = MqttSeal.key(Base64Lite.encode(ByteArray(32) { it.toByte() }).replace('+', '-').replace('/', '_'))!!
    assertArrayEquals(standard, urlSafe)
    assertNull(MqttSeal.key("  "))
    assertThrows(RelayException::class.java) { MqttSeal.key("AAEC") }
  }

  @Test fun base64RoundTrips() {
    for (size in 0..40) {
      val bytes = ByteArray(size) { (it * 37 + 11).toByte() }
      assertArrayEquals(bytes, Base64Lite.decode(Base64Lite.encode(bytes)))
    }
  }

  @Test fun packetReaderSplitsAcrossChunks() {
    val publish = MqttPacket.publish("t", ByteArray(300) { 1 }, 7)
    val reader = MqttPacketReader()
    reader.append(publish.copyOfRange(0, 2))
    assertNull(reader.next())
    reader.append(publish.copyOfRange(2, publish.size) + byteArrayOf(0x40, 0x02, 0x00, 0x07))
    val first = reader.next()!!
    assertEquals(3, first.type)
    assertEquals(3 + 2 + 300, first.body.size)
    val ack = reader.next()!!
    assertEquals(4, ack.type)
    assertArrayEquals(byteArrayOf(0x00, 0x07), ack.body)
    assertNull(reader.next())
  }

  @Test fun remainingLengthEncoding() {
    assertArrayEquals(byteArrayOf(0x00), MqttPacket.remainingLength(0))
    assertArrayEquals(byteArrayOf(0x7F), MqttPacket.remainingLength(127))
    assertArrayEquals(byteArrayOf(0x80.toByte(), 0x01), MqttPacket.remainingLength(128))
    assertArrayEquals(byteArrayOf(0xFF.toByte(), 0x7F), MqttPacket.remainingLength(16383))
  }

  @Test fun connectCarriesCredentialsOnlyWhenSet() {
    val anonymous = MqttPacket.connect("c", "", "secret")
    assertEquals(0x02, anonymous[9].toInt()) // clean session only
    val withLogin = MqttPacket.connect("c", "u", "p")
    assertEquals(0xC2, withLogin[9].toInt() and 0xFF)
  }
}

class SmsCodeTest {
  private fun code(body: String) = SmsCode.extract(body)

  @Test fun commonChineseFormats() {
    assertEquals("482913", code("【某银行】您的验证码为482913，5分钟内有效，请勿泄露。"))
    assertEquals("6081", code("验证码：6081（登录），如非本人操作请忽略"))
    assertEquals("739201", code("【某平台】739201是您的动态码，10分钟内有效。"))
    assertEquals("55120", code("您正在修改密码，校验码 55120，请勿告诉他人"))
    assertEquals("884213", code("【某服務】您的驗證碼是884213"))
  }

  @Test fun englishFormats() {
    assertEquals("123456", code("Your verification code is 123456. It expires in 10 minutes."))
    assertEquals("9087", code("G-9087? No: use code 9087 to sign in"))
    assertEquals("772211", code("772211 is your OTP for login"))
  }

  @Test fun prefersTheNumberNearestTheKeyword() {
    assertEquals("246810", code("订单号20240512已支付，验证码246810，客服电话95555"))
    assertEquals("135790", code("尾号8888的卡，验证码135790"))
  }

  @Test fun ignoresMessagesWithoutAKeyword() {
    assertNull(code("您尾号1234的卡消费56.00元"))
    assertNull(code("会议改到明天 1530，地点 302"))
  }

  @Test fun ignoresDigitsGluedToLettersOrNumbersAround() {
    assertNull(code("验证码见邮件，订单 AB123456"))
    assertNull(code("验证码相关问题请拨打 400-820-8820"))
    assertNull(code("验证码 123，请重试")) // too short
    assertNull(code("验证码 123456789")) // too long
  }
}

class CodeRulesTest {
  @Test fun extraKeywordsCountAsKeywords() {
    val body = "【某驿站】您的包裹已到，取件码 3-2-1108，请凭 8826 取件"
    assertNull(SmsCode.extract(body))
    assertEquals("8826", SmsCode.extract(body, CodeRules(keywords = listOf("凭"))))
    assertEquals("5521", SmsCode.extract("提货码5521", CodeRules(keywords = listOf("提货码"))))
  }

  @Test fun customPatternSendsGroupOneOrTheWholeMatch() {
    val body = "Your login code: A3F9K2 (expires in 5 min)"
    assertEquals("A3F9K2", SmsCode.extract(body, CodeRules(pattern = """code:\s*([A-Z0-9]{6})""")))
    assertEquals("3-2-1108", SmsCode.extract("取件码 3-2-1108", CodeRules(pattern = """\d-\d-\d{4}""")))
  }

  @Test fun fallsBackToBuiltInWhenThePatternFindsNothing() {
    assertEquals("482913", SmsCode.extract("验证码 482913", CodeRules(pattern = "取件码([0-9]+)")))
  }

  @Test fun invalidOrRunawayPatternsAreSkipped() {
    assertEquals("482913", SmsCode.extract("验证码 482913", CodeRules(pattern = "([0-9")))
    assertThrows(IllegalArgumentException::class.java) { SmsCode.compile("([0-9") }
    // Catastrophic backtracking: gives up within the time budget and falls back.
    val evil = "验证码 482913 " + "a".repeat(40) + "!"
    val start = System.currentTimeMillis()
    assertEquals("482913", SmsCode.extract(evil, CodeRules(pattern = "(a+)+$")))
    assert(System.currentTimeMillis() - start < 2_000)
  }

  @Test fun overlongMatchesAreNotSent() {
    val body = "验证码 482913 " + "x".repeat(100)
    assertEquals("482913", SmsCode.extract(body, CodeRules(pattern = "(.*)")))
  }

  @Test fun normalizeTrimsAndDedupes() {
    val rules = CodeRules(listOf(" 取件码 ", "", "取件码", "OTP", "otp"), "  x  ").normalized()
    assertEquals(listOf("取件码", "OTP"), rules.keywords)
    assertEquals("x", rules.pattern)
  }
}
