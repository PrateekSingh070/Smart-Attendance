package com.smat.student

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.IOException
import java.net.SocketTimeoutException

data class StudentState(
    val email: String = "",
    val records: List<AttendanceRecord> = emptyList(),
    val historyLoaded: Boolean = false,
    val busy: Boolean = false,
    val listening: Boolean = false,
    val notice: String = "",
    val error: String = ""
)

class StudentViewModel(application: Application) : AndroidViewModel(application) {
    private val api = AttendanceApi()
    private val mutableState = MutableStateFlow(StudentState())
    val state = mutableState.asStateFlow()
    private var listeningJob: Job? = null

    fun authenticate(email: String, password: String, createAccount: Boolean) = perform(
        timeoutMessage = if (createAccount) {
            "The server took too long. Try signing in with these details before creating the account again."
        } else {
            "The server took too long. Try signing in again."
        }
    ) {
        val studentEmail = withContext(Dispatchers.IO) { api.authenticate(email, password, createAccount) }
        mutableState.value = mutableState.value.copy(email = studentEmail)
        loadHistory()
    }

    fun refresh() = perform { loadHistory() }

    private suspend fun loadHistory() {
        val records = withContext(Dispatchers.IO) { api.history() }
        mutableState.value = mutableState.value.copy(records = records, historyLoaded = true)
    }

    fun listen() {
        val current = mutableState.value
        if (current.busy || current.email.isEmpty() || listeningJob?.isCompleted == false) return
        mutableState.value = current.copy(listening = true, notice = "", error = "")
        listeningJob = viewModelScope.launch {
            try {
                val code = withContext(Dispatchers.IO) { listenForCode(getApplication()) }
                mutableState.value = mutableState.value.copy(listening = false)
                if (code == null) {
                    showError("No classroom signal detected. Move closer to the teacher and try again.")
                } else {
                    perform {
                        val marked = withContext(Dispatchers.IO) { api.mark(code) }
                        val notice = if (marked) "Attendance recorded." else "You already checked in to this session."
                        mutableState.value = mutableState.value.copy(notice = notice)
                        loadHistory()
                    }
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                showError(error.message ?: "Could not use the microphone.")
            } finally {
                mutableState.value = mutableState.value.copy(listening = false)
            }
        }
    }

    fun stopListening() {
        listeningJob?.cancel()
    }

    fun signOut() {
        if (mutableState.value.busy) return
        stopListening()
        api.signOut()
        mutableState.value = StudentState()
    }

    fun showError(message: String) {
        mutableState.value = mutableState.value.copy(error = message)
    }

    private fun perform(
        timeoutMessage: String = "The server took too long to respond. Try again.",
        action: suspend () -> Unit
    ) {
        val current = mutableState.value
        if (current.busy || current.listening) return
        mutableState.value = current.copy(busy = true, error = "")
        viewModelScope.launch {
            try {
                action()
            } catch (error: CancellationException) {
                throw error
            } catch (error: ApiFailure) {
                if (error.status == 401 && mutableState.value.email.isNotEmpty()) {
                    api.signOut()
                    mutableState.value = StudentState(error = "Your session expired. Sign in again.")
                } else {
                    showError(error.message ?: "The server rejected the request.")
                }
            } catch (_: SocketTimeoutException) {
                showError(timeoutMessage)
            } catch (_: IOException) {
                showError("Could not reach Smart Attendance. Check your connection and try again.")
            } catch (_: Exception) {
                showError("The server returned an unexpected response.")
            } finally {
                mutableState.value = mutableState.value.copy(busy = false)
            }
        }
    }
}