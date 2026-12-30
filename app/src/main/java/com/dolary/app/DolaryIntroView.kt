package com.dolary.app

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.Shader
import android.util.AttributeSet
import android.view.View
import android.view.animation.PathInterpolator

/**
 * Native startup surface shown immediately after Android's platform starting window.
 *
 * The artwork is the supplied Dolary startup image. The image itself is not redrawn or
 * reconstructed; only the timing/motion is animated around it.
 */
class DolaryIntroView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null
) : View(context, attrs) {

    var onAnimationReady: (() -> Unit)? = null

    private val artwork: Bitmap =
        BitmapFactory.decodeResource(resources, R.drawable.dolary_intro)
    private val imagePaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    private val glowPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val maskPaint = Paint(Paint.ANTI_ALIAS_FLAG)

    private var artworkAlpha = 0f
    private var artworkScale = 0.96f
    private var glowAlpha = 0f
    private var textAlpha = 0f
    private var animationReady = false
    private var animator: ValueAnimator? = null

    private val interpolator = PathInterpolator(0.20f, 0.90f, 0.30f, 1.00f)

    init {
        setBackgroundColor(Color.rgb(9, 17, 30))
        setLayerType(View.LAYER_TYPE_HARDWARE, null)
        isClickable = false
        isFocusable = false
    }

    fun start() {
        if (animator != null || animationReady) return

        artworkAlpha = 0f
        artworkScale = 0.96f
        glowAlpha = 0f
        textAlpha = 0f
        alpha = 1f

        animator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 900L
            addUpdateListener { valueAnimator ->
                val elapsed = valueAnimator.animatedFraction * 900f

                when {
                    elapsed < 150f -> {
                        val p = interpolator.getInterpolation(elapsed / 150f)
                        artworkAlpha = p
                        artworkScale = 0.96f + (0.01f * p)
                        glowAlpha = 0f
                        textAlpha = 0f
                    }

                    elapsed < 500f -> {
                        val p = interpolator.getInterpolation((elapsed - 150f) / 350f)
                        artworkAlpha = 1f
                        artworkScale = 0.97f + (0.03f * p)
                        glowAlpha = 0f
                        textAlpha = 0f
                    }

                    elapsed < 700f -> {
                        val p = interpolator.getInterpolation((elapsed - 500f) / 200f)
                        artworkAlpha = 1f
                        artworkScale = 1f
                        glowAlpha = 0.08f * p
                        textAlpha = 0f
                    }

                    else -> {
                        val p = interpolator.getInterpolation((elapsed - 700f) / 200f)
                        artworkAlpha = 1f
                        artworkScale = 1f
                        glowAlpha = 0.08f
                        textAlpha = p
                    }
                }

                invalidate()
            }
            addListener(object : android.animation.Animator.AnimatorListener {
                override fun onAnimationStart(animation: android.animation.Animator) = Unit
                override fun onAnimationCancel(animation: android.animation.Animator) = Unit
                override fun onAnimationRepeat(animation: android.animation.Animator) = Unit

                override fun onAnimationEnd(animation: android.animation.Animator) {
                    if (animator !== animation) return
                    artworkAlpha = 1f
                    artworkScale = 1f
                    glowAlpha = 0.08f
                    textAlpha = 1f
                    animationReady = true
                    animator = null
                    invalidate()
                    onAnimationReady?.invoke()
                }
            })
            start()
        }
    }

    fun playExit(onEnd: () -> Unit) {
        animator?.cancel()
        animator = null
        animate()
            .alpha(0f)
            .setDuration(220L)
            .setInterpolator(interpolator)
            .withEndAction(onEnd)
            .start()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)

        if (artwork.width <= 0 || artwork.height <= 0) return

        val viewWidth = width.toFloat()
        val viewHeight = height.toFloat()
        if (viewWidth <= 0f || viewHeight <= 0f) return

        val baseScale = maxOf(
            viewWidth / artwork.width.toFloat(),
            viewHeight / artwork.height.toFloat()
        )
        val totalScale = baseScale * artworkScale
        val drawWidth = artwork.width * totalScale
        val drawHeight = artwork.height * totalScale
        val left = (viewWidth - drawWidth) * 0.5f
        val top = (viewHeight - drawHeight) * 0.5f

        imagePaint.alpha = (artworkAlpha * 255f).toInt().coerceIn(0, 255)
        canvas.drawBitmap(
            artwork,
            null,
            android.graphics.RectF(left, top, left + drawWidth, top + drawHeight),
            imagePaint
        )

        if (glowAlpha > 0f && artworkAlpha > 0f) {
            val logoCenterX = left + (432f * totalScale)
            val logoCenterY = top + (755f * totalScale)
            val radius = 235f * totalScale

            glowPaint.shader = RadialGradient(
                logoCenterX,
                logoCenterY,
                radius,
                intArrayOf(
                    Color.argb((255f * glowAlpha).toInt(), 24, 144, 255),
                    Color.argb((110f * glowAlpha).toInt(), 24, 144, 255),
                    Color.TRANSPARENT
                ),
                floatArrayOf(0f, 0.42f, 1f),
                Shader.TileMode.CLAMP
            )
            canvas.drawCircle(logoCenterX, logoCenterY, radius, glowPaint)
            glowPaint.shader = null
        }

        if (artworkAlpha > 0f && textAlpha < 1f) {
            // The supplied artwork already contains the exact "from Aehmtech" pixels.
            // This mask temporarily hides only that exact region so the original text can
            // fade in without recreating or restyling the typography.
            val maskAlpha = ((1f - textAlpha) * artworkAlpha * 255f)
                .toInt()
                .coerceIn(0, 255)
            maskPaint.color = Color.argb(maskAlpha, 0, 9, 26)

            val textLeft = left + (315f * totalScale)
            val textTop = top + (1320f * totalScale)
            val textRight = left + (555f * totalScale)
            val textBottom = top + (1420f * totalScale)
            canvas.drawRect(textLeft, textTop, textRight, textBottom, maskPaint)
        }
    }

    override fun onDetachedFromWindow() {
        animator?.cancel()
        animator = null
        super.onDetachedFromWindow()
    }
}