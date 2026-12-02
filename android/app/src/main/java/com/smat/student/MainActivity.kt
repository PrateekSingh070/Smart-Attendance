package com.smat.student

import android.Manifest
import android.content.pm.PackageManager
import android.os.Bundle
import android.util.Patterns
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

private val Ink = Color(0xFF10261F)
private val Mint = Color(0xFFD6F7A7)
private val Paper = Color(0xFFF5F7F1)
private val Palette = lightColorScheme(
    primary = Color(0xFF20583D), secondary = Color(0xFF456151),
    background = Paper, surface = Color.White, onSurface = Ink, onBackground = Ink
)
private val DateLabel = DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT)

class MainActivity : ComponentActivity() {
    private val student by viewModels<StudentViewModel>()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            val state by student.state.collectAsStateWithLifecycle()
            val microphone = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { allowed ->
                if (allowed) student.listen() else student.showError("Allow microphone access to check in by sound.")
            }
            MaterialTheme(colorScheme = Palette) {
                Scaffold(containerColor = Paper) { insets ->
                    val modifier = Modifier.fillMaxSize().padding(insets).imePadding()
                    if (state.email.isEmpty()) {
                        StudentAuth(
                            state.busy, state.error, student::authenticate,
                            clearError = { student.showError("") }, modifier = modifier
                        )
                    } else {
                        Dashboard(state, modifier, student::signOut, student::refresh) {
                            if (state.listening) student.stopListening()
                            else if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) student.listen()
                            else microphone.launch(Manifest.permission.RECORD_AUDIO)
                        }
                    }
                }
            }
        }
    }

    override fun onStop() {
        student.stopListening()
        super.onStop()
    }
}

@Composable
private fun StudentAuth(
    busy: Boolean,
    error: String,
    authenticate: (String, String, Boolean) -> Unit,
    clearError: () -> Unit,
    modifier: Modifier
) {
    var createAccount by rememberSaveable { mutableStateOf(false) }
    var email by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var confirmation by remember { mutableStateOf("") }
    val action = if (createAccount) "Create account" else "Sign in"
    val validRegistration = Patterns.EMAIL_ADDRESS.matcher(email.trim()).matches() && password == confirmation
    LazyColumn(modifier, contentPadding = PaddingValues(24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        item {
            SignalCard("Student portal", "Smart Attendance", "Check in to class with your phone and view your attendance history.")
        }
        item { Text(if (createAccount) "Create student account" else action, style = MaterialTheme.typography.headlineSmall) }
        item {
            OutlinedTextField(email, { email = it }, Modifier.fillMaxWidth(), label = { Text("Student email") },
                enabled = !busy, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email))
        }
        item {
            OutlinedTextField(password, { password = it }, Modifier.fillMaxWidth(), label = { Text("Password") },
                enabled = !busy, singleLine = true, visualTransformation = PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password))
        }
        if (createAccount) item {
            val mismatch = confirmation.isNotEmpty() && confirmation != password
            OutlinedTextField(
                confirmation, { confirmation = it }, Modifier.fillMaxWidth(),
                label = { Text("Confirm password") }, singleLine = true,
                enabled = !busy, isError = mismatch,
                supportingText = if (mismatch) ({ Text("Passwords must match.") }) else null,
                visualTransformation = PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password)
            )
        }
        if (error.isNotBlank()) item { Text(error, color = MaterialTheme.colorScheme.error) }
        item {
            Button(
                onClick = { authenticate(email.trim(), password, createAccount) },
                enabled = !busy && email.isNotBlank() && password.isNotEmpty() &&
                    (!createAccount || validRegistration),
                modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp)
            ) { Text(if (busy) "Please wait…" else action) }
        }
        item {
            TextButton(
                enabled = !busy,
                modifier = Modifier.fillMaxWidth(),
                onClick = {
                    createAccount = !createAccount
                    password = ""
                    confirmation = ""
                    clearError()
                }
            ) { Text(if (createAccount) "Back to sign in" else "Create student account") }
        }
    }
}

@Composable
private fun Dashboard(
    state: StudentState, modifier: Modifier, signOut: () -> Unit, refresh: () -> Unit, toggleListener: () -> Unit
) {
    LazyColumn(modifier, contentPadding = PaddingValues(24.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Smart Attendance", style = MaterialTheme.typography.titleLarge)
                    Text(state.email, style = MaterialTheme.typography.bodySmall)
                }
                TextButton(onClick = signOut, enabled = !state.busy) { Text("Sign out") }
            }
        }
        item {
            SignalCard("Classroom check-in", if (state.listening) "Listening…" else "Check in",
                if (state.listening) "Keep your phone near the teacher’s speaker." else "Start listening when your teacher broadcasts the classroom signal.") {
                Button(
                    onClick = toggleListener, enabled = !state.busy,
                    colors = ButtonDefaults.buttonColors(containerColor = Mint, contentColor = Ink),
                    modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp)
                ) { Text(if (state.listening) "Stop listening" else "Start listening") }
            }
        }
        if (state.busy || state.listening) item { LinearProgressIndicator(Modifier.fillMaxWidth()) }
        if (state.notice.isNotBlank()) item { Text(state.notice, color = Palette.primary) }
        if (state.error.isNotBlank()) item { Text(state.error, color = Palette.error) }
        item {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text("Your attendance", style = MaterialTheme.typography.titleLarge)
                TextButton(onClick = refresh, enabled = !state.busy && !state.listening) { Text("Refresh") }
            }
        }
        if (state.historyLoaded && state.records.isEmpty()) item { Text("No attendance records yet.") }
        items(state.records, key = { it.id }) { record ->
            Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(record.course, style = MaterialTheme.typography.titleMedium)
                        Text(DateLabel.format(record.date.atZone(ZoneId.systemDefault())), style = MaterialTheme.typography.bodySmall)
                    }
                    Text("Present", color = Palette.primary, style = MaterialTheme.typography.labelMedium)
                }
            }
        }
    }
}

@Composable
private fun SignalCard(label: String, title: String, message: String, action: (@Composable () -> Unit)? = null) {
    Card(colors = CardDefaults.cardColors(containerColor = Ink, contentColor = Color.White)) {
        Column(Modifier.fillMaxWidth().padding(22.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(label, Modifier.weight(1f), color = Mint, style = MaterialTheme.typography.labelLarge)
                Canvas(Modifier.size(width = 48.dp, height = 25.dp)) {
                    listOf(0.28f, 0.65f, 0.96f, 0.51f, 0.30f).forEachIndexed { index, height ->
                        val x = size.width * (index + 1) / 6
                        val half = size.height * height / 2
                        drawLine(Mint, Offset(x, center.y - half), Offset(x, center.y + half), 3.dp.toPx(), StrokeCap.Round)
                    }
                }
            }
            Text(title, style = MaterialTheme.typography.headlineMedium)
            Text(message, color = Color(0xFFDAE8DE), style = MaterialTheme.typography.bodyMedium)
            action?.invoke()
        }
    }
}