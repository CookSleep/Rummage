package com.cooksleep.rummage.storage

import org.junit.Assert.assertEquals
import org.junit.Test

class NotificationLanguageTest {
  @Test
  fun explicitLanguageOverridesSystem() {
    assertEquals("ru", notificationLanguage("ru", listOf("zh-CN", "en")))
    assertEquals("en", notificationLanguage("en", listOf("zh-CN")))
    assertEquals("zh-CN", notificationLanguage("zh-CN", listOf("en-US")))
  }

  @Test
  fun automaticLanguageFollowsSystem() {
    for (tag in listOf("zh", "zh-CN", "zh-TW", "zh-HK", "ZH-Hans")) {
      assertEquals("zh-CN", notificationLanguage("auto", listOf(tag)))
    }
    for (tag in listOf("en", "de", "ja", "")) {
      assertEquals("en", notificationLanguage("auto", listOf(tag)))
    }
    assertEquals("zh-CN", notificationLanguage("auto", listOf("ja-JP", "zh-CN")))
    assertEquals("en", notificationLanguage("auto", listOf("en-US", "zh-CN")))
    assertEquals("ru", notificationLanguage("auto", listOf("de", "ja-JP", " RU-RU ", "zh-CN")))
    assertEquals("en", notificationLanguage("auto", listOf("en-GB", "ru")))
    assertEquals("zh-CN", notificationLanguage("auto", listOf("zh-HK", "ru-RU")))
    assertEquals("ru", notificationLanguage(null, listOf("ru", "en")))
    assertEquals("en", notificationLanguage("auto", emptyList()))
    assertEquals("zh-CN", notificationLanguage(null, listOf("zh")))
  }
}
