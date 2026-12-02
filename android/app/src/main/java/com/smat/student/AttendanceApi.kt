package com.smat.student

import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.net.HttpURLConnection
import java.net.URI
import java.time.Instant

data class AttendanceRecord(val id: String, val course: String, val date: Instant)
class ApiFailure(val status: Int, message: String) : Exception(message)

class AttendanceApi {
    private val origin = "https://smart-attendance-five-wine.vercel.app"
    private var access = ""
    private var refresh = ""

    fun authenticate(email: String, password: String, createAccount: Boolean): String {
        val credentials = JSONObject().put("email", email).put("password", password)
        if (createAccount) credentials.put("role", "student")
        val path = if (createAccount) "/auth/register" else "/auth/login"
        val response = request(path, credentials) as JSONObject
        val user = response.getJSONObject("user")
        if (user.getString("role") != "student") {
            throw ApiFailure(403, "Sign in with a student account.")
        }
        val studentEmail = user.getString("email")
        val accessToken = response.getString("accessToken")
        val refreshToken = response.getString("refreshToken")
        access = accessToken
        refresh = refreshToken
        return studentEmail
    }

    fun signOut() {
        access = ""
        refresh = ""
    }

    fun mark(code: String): Boolean {
        val response = authorized("/attendance/mark-by-code", JSONObject().put("code", code)) as JSONObject
        return response.getBoolean("marked")
    }

    fun history(): List<AttendanceRecord> {
        val rows = authorized("/attendance/me") as JSONArray
        return List(rows.length()) { index ->
            val row = rows.getJSONObject(index)
            val course = if (row.isNull("class_id")) row.getString("session_id").take(8) else row.getString("class_id")
            AttendanceRecord(row.get("id").toString(), course, Instant.parse(row.getString("timestamp")))
        }
    }

    private fun authorized(path: String, body: JSONObject? = null): Any {
        try {
            return request(path, body, access)
        } catch (error: ApiFailure) {
            if (error.status != 401 || refresh.isEmpty()) throw error
        }
        try {
            val response = request("/auth/refresh", JSONObject().put("refreshToken", refresh)) as JSONObject
            access = response.getString("accessToken")
        } catch (error: ApiFailure) {
            if (error.status == 401 || error.status == 403) {
                signOut()
                throw ApiFailure(401, "Your session expired. Sign in again.")
            }
            throw error
        }
        return request(path, body, access)
    }

    private fun request(path: String, body: JSONObject? = null, token: String = ""): Any {
        val connection = URI.create(origin + path).toURL().openConnection() as HttpURLConnection
        try {
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 12_000
            connection.readTimeout = if (body == null) 12_000 else 45_000
            connection.setRequestProperty("Accept", "application/json")
            if (token.isNotEmpty()) connection.setRequestProperty("Authorization", "Bearer " + token)
            if (body != null) {
                connection.requestMethod = "POST"
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            }
            val status = connection.responseCode
            val successful = status in 200..299
            val stream = if (successful) connection.inputStream else connection.errorStream
            val content = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
            if (!successful) {
                val fallback = "Server request failed (" + status + ")."
                val message = runCatching { JSONObject(content).optString("message", fallback) }.getOrDefault(fallback)
                throw ApiFailure(status, message.ifBlank { fallback })
            }
            return JSONTokener(content).nextValue()
        } finally {
            connection.disconnect()
        }
    }
}