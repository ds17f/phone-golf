package com.phonegolf.app

import android.content.Context
import org.json.JSONObject

/** A golf course from courses/catalog.json: 18 holes, one hole each day. The server reads the same file. */
data class Layout(val id: String, val name: String, val detail: String, val pars: List<Int>) {
    val par get() = pars.sum()
}

object Catalog {
    @Volatile private var cached: List<Layout>? = null

    /** The courses in the order of the file. The Practice Course (par 0) is last. */
    fun all(context: Context): List<Layout> = cached ?: synchronized(this) {
        cached ?: parse(context.assets.open("catalog.json").bufferedReader().use { it.readText() }).also { cached = it }
    }

    fun parse(text: String): List<Layout> {
        val a = JSONObject(text).getJSONArray("courses")
        return (0 until a.length()).map { i ->
            val o = a.getJSONObject(i)
            val p = o.getJSONArray("pars")
            Layout(o.getString("id"), o.getString("name"), o.getString("detail"), (0 until p.length()).map(p::getInt))
        }
    }

    fun layout(context: Context, id: String?): Layout? = all(context).firstOrNull { it.id == id }
    fun first(context: Context): Layout = all(context).first()
}
