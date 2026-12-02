package com.smat.student

import kotlin.math.PI
import kotlin.math.sin
import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ToneDecoderTest {
    @Test
    fun decodesRepeatedDigitsAcrossSampleRatesAndStartOffsets() {
        for (rate in listOf(44_100, 48_000)) {
            for (code in listOf("002233", "999999", "012345", "987654")) {
                for (offset in listOf(0, 1, 12, 59, 173)) {
                    for (frequencyOffset in listOf(-5.0, 0.0, 5.0)) {
                        assertEquals(
                            "rate=$rate, offset=$offset, frequencyOffset=$frequencyOffset",
                            code,
                            decode(code, rate, offset, frequencyOffset)
                        )
                    }
                }
            }
        }
    }

    @Test
    fun ignoresNoiseWithoutClassroomSignal() {
        for (rate in listOf(44_100, 48_000)) {
            assertNull(decode(null, rate, 0, 0.0))
        }
    }

    private fun decode(code: String?, rate: Int, offsetMs: Int, frequencyOffset: Double): String? {
        val decoder = ToneDecoder(rate)
        val noise = Random(501)
        val prelude = rate * offsetMs / 1000
        val samples = ShortArray(rate * 3) { index ->
            val elapsed = (index - prelude).toDouble() / rate
            val symbol = (elapsed * 4).toInt()
            val frequency = when {
                elapsed < 0 || code == null -> 0.0
                symbol == 0 -> 19_500.0
                symbol <= code.length -> 18_100.0 + 30 * code[symbol - 1].digitToInt()
                else -> 0.0
            }
            val tone = if (frequency == 0.0) 0.0 else 2600 * sin(2 * PI * (frequency + frequencyOffset) * index / rate)
            (tone + noise.nextInt(-400, 401)).toInt().toShort()
        }
        for (start in 0..samples.size - decoder.frameSize step decoder.hopSize) {
            decoder.accept(samples.copyOfRange(start, start + decoder.frameSize))?.let { return it }
        }
        return null
    }
}