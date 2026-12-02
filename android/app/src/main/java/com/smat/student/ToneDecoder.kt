package com.smat.student

import kotlin.math.PI
import kotlin.math.cos

/** Windows advance by 20 ms. Sampling by position preserves consecutive equal digits. */
class ToneDecoder(private val sampleRate: Int) {
    val frameSize = sampleRate / 10
    val hopSize = sampleRate / 50
    private val frequencies = (0..9).map { 18100 + 30 * it } + 19500
    private val coefficients = frequencies.map { 2 * cos(2 * PI * it / sampleRate) }
    private val window = DoubleArray(frameSize) { 0.5 - 0.5 * cos(2 * PI * it / (frameSize - 1)) }
    private val weighted = DoubleArray(frameSize)
    private val code = StringBuilder()
    private var frame = 0
    private var syncStart = -1
    private var syncLength = 0
    private var nextSample = -1

    fun accept(samples: ShortArray): String? {
        weighted.indices.forEach { weighted[it] = samples[it] / 32768.0 * window[it] }
        val powers = coefficients.map(::power)
        val strongest = powers.indices.maxBy { powers[it] }
        val competing = powers.indices.filter { it != strongest }.maxOf { powers[it] }
        val symbol = if (powers[strongest] > 0.5 && powers[strongest] > competing * 2.5) strongest else -1
        val current = frame++

        if (symbol == 10) {
            if (syncLength == 0) syncStart = current
            syncLength++
            if (syncLength == 5) {
                code.clear()
                nextSample = syncStart + 17
            }
            return null
        }
        syncLength = 0
        if (current != nextSample) return null
        if (symbol !in 0..9) {
            nextSample = -1
            return null
        }
        code.append(symbol)
        // A 250 ms symbol spans 12.5 hops. Round from the sync anchor each time.
        nextSample = syncStart + 17 + (code.length * 25 + 1) / 2
        return if (code.length == 6) code.toString().also { nextSample = -1 } else null
    }

    private fun power(coefficient: Double): Double {
        var previous = 0.0
        var older = 0.0
        for (sample in weighted) {
            val next = sample + coefficient * previous - older
            older = previous
            previous = next
        }
        return previous * previous + older * older - coefficient * previous * older
    }
}