package com.cooksleep.rummage.storage

import android.content.Context
import android.content.res.Configuration
import android.content.res.Resources
import java.util.Locale

internal const val NOTIFICATION_PREFS = "rummage_notifications"

internal fun notificationLanguage(mode: String?, systems: List<String>): String {
  if (mode == "zh-CN" || mode == "ru" || mode == "en") return mode
  for (raw in systems) {
    val tag = raw.trim()
    when {
      tag.startsWith("zh", ignoreCase = true) -> return "zh-CN"
      tag.startsWith("ru", ignoreCase = true) -> return "ru"
      tag.startsWith("en", ignoreCase = true) -> return "en"
    }
  }
  return "en"
}

/** 作业可在没有界面的新进程中运行，自动模式每次按系统当前的首选语言列表解析。 */
internal fun localizedContext(context: Context): Context {
  val prefs = context.getSharedPreferences(NOTIFICATION_PREFS, Context.MODE_PRIVATE)
  val locales = Resources.getSystem().configuration.locales
  val systems = (0 until locales.size()).map { locales[it].toLanguageTag() }
  val language = notificationLanguage(prefs.getString("mode", "auto"), systems)
  val config = Configuration(context.resources.configuration)
  config.setLocale(Locale.forLanguageTag(language))
  return context.createConfigurationContext(config)
}
