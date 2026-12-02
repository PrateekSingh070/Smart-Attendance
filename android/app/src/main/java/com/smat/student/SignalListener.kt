package com.smat.student

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.SystemClock
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive

@SuppressLint("MissingPermission")
suspend fun listenForCode(context: Context): String? {
    val audio = context.getSystemService(AudioManager::class.java)
    val unprocessed = audio.getProperty(AudioManager.PROPERTY_SUPPORT_AUDIO_SOURCE_UNPROCESSED) == "true"
    val source = if (unprocessed) MediaRecorder.AudioSource.UNPROCESSED else MediaRecorder.AudioSource.VOICE_RECOGNITION
    val rate = 48_000
    val channel = AudioFormat.CHANNEL_IN_MONO
    val encoding = AudioFormat.ENCODING_PCM_16BIT
    val minBytes = AudioRecord.getMinBufferSize(rate, channel, encoding)
    check(minBytes > 0) { "This device does not support 48 kHz microphone capture." }
    val decoder = ToneDecoder(rate)
    val frame = ShortArray(decoder.frameSize)
    val recorder = AudioRecord(source, rate, channel, encoding, maxOf(minBytes, frame.size * 4))
    try {
        check(recorder.state == AudioRecord.STATE_INITIALIZED) { "The microphone could not be opened." }
        recorder.startRecording()
        val deadline = SystemClock.elapsedRealtime() + 20_000
        var offset = 0
        while (SystemClock.elapsedRealtime() < deadline) {
            currentCoroutineContext().ensureActive()
            val count = recorder.read(frame, offset, frame.size - offset, AudioRecord.READ_BLOCKING)
            check(count > 0) { "Microphone capture stopped." }
            offset += count
            if (offset == frame.size) {
                decoder.accept(frame)?.let { return it }
                frame.copyInto(frame, startIndex = decoder.hopSize)
                offset = frame.size - decoder.hopSize
            }
        }
        return null
    } finally {
        recorder.release()
    }
}