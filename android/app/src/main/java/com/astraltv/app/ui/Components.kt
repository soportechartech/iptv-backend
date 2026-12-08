package com.astraltv.app.ui

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.SubcomposeAsyncImage
import com.astraltv.app.R

/**
 * Elemento que se puede elegir con el control remoto (flechas + OK) o con el dedo.
 * Cuando tiene el foco se agranda y se marca con un borde celeste.
 */
@Composable
fun Focusable(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    shape: Shape = RoundedCornerShape(12.dp),
    selected: Boolean = false,
    focusScale: Float = 1.06f,
    onFocus: (() -> Unit)? = null,
    content: @Composable (focused: Boolean) -> Unit,
) {
    val src = remember { MutableInteractionSource() }
    val focused by src.collectIsFocusedAsState()
    if (focused && onFocus != null) androidx.compose.runtime.LaunchedEffect(Unit) { onFocus() }
    val scale by animateFloatAsState(if (focused) focusScale else 1f, label = "scale")
    Box(
        modifier
            .scale(scale)
            .clip(shape)
            .background(
                when {
                    focused -> AstralColors.Panel2
                    selected -> AstralColors.Accent.copy(alpha = 0.24f)
                    else -> Color.Transparent
                }
            )
            .border(if (focused) 3.dp else 0.dp, if (focused) AstralColors.Focus else Color.Transparent, shape)
            .clickable(interactionSource = src, indication = null, onClick = onClick),
        propagateMinConstraints = true,
    ) { content(focused) }
}

/** Botón grande con foco visible. */
@Composable
fun AButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, primary: Boolean = true) {
    Focusable(onClick, modifier, shape = RoundedCornerShape(10.dp), focusScale = 1.04f) { _ ->
        Box(
            Modifier
                .background(
                    if (primary) Brush.horizontalGradient(listOf(AstralColors.Accent, AstralColors.Accent2))
                    else Brush.horizontalGradient(listOf(AstralColors.Panel2, AstralColors.Panel2))
                )
                .padding(horizontal = 22.dp, vertical = 12.dp),
            contentAlignment = Alignment.Center,
        ) {
            Text(text, color = if (primary) Color.White else AstralColors.Text, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
        }
    }
}

@Composable
fun Logo(url: String?, title: String, modifier: Modifier = Modifier, contentScale: ContentScale = ContentScale.Crop) {
    val placeholder = @Composable {
        Box(
            Modifier.fillMaxSize().background(Brush.linearGradient(listOf(AstralColors.Panel2, AstralColors.Accent.copy(alpha = 0.35f)))),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                title.take(18), color = AstralColors.Text, fontSize = 13.sp, textAlign = TextAlign.Center,
                maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(6.dp),
            )
        }
    }
    if (url.isNullOrBlank()) Box(modifier) { placeholder() }
    else SubcomposeAsyncImage(
        model = url, contentDescription = title, contentScale = contentScale, modifier = modifier,
        loading = { placeholder() }, error = { placeholder() },
    )
}

/** Póster vertical para películas y series, con barra de progreso opcional. */
@Composable
fun PosterCard(title: String, logo: String?, onClick: () -> Unit, modifier: Modifier = Modifier, progress: Float = 0f, onFocus: (() -> Unit)? = null) {
    Focusable(onClick, modifier.width(132.dp), onFocus = onFocus) { focused ->
        Column(Modifier.padding(4.dp)) {
            Box(Modifier.fillMaxWidth().aspectRatio(2f / 3f).clip(RoundedCornerShape(10.dp))) {
                Logo(logo, title, Modifier.fillMaxSize())
                if (progress > 0.01f) {
                    Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().height(4.dp).background(Color(0x80000000)))
                    Box(Modifier.align(Alignment.BottomStart).fillMaxWidth(progress.coerceIn(0f, 1f)).height(4.dp).background(AstralColors.Accent))
                }
            }
            Text(
                title, maxLines = 2, overflow = TextOverflow.Ellipsis, fontSize = 13.sp,
                color = if (focused) AstralColors.Text else AstralColors.Muted, modifier = Modifier.padding(top = 4.dp, start = 2.dp, end = 2.dp),
            )
        }
    }
}

/** Tarjeta horizontal para canales en vivo. */
@Composable
fun ChannelCard(title: String, logo: String?, onClick: () -> Unit, modifier: Modifier = Modifier) {
    Focusable(onClick, modifier.width(180.dp)) { focused ->
        Column(Modifier.padding(4.dp)) {
            Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f).clip(RoundedCornerShape(10.dp)).background(AstralColors.Panel2), contentAlignment = Alignment.Center) {
                Logo(logo, title, Modifier.fillMaxSize().padding(10.dp), contentScale = ContentScale.Fit)
            }
            Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis, fontSize = 13.sp, color = if (focused) AstralColors.Text else AstralColors.Muted, modifier = Modifier.padding(top = 4.dp, start = 2.dp))
        }
    }
}

/** Fila de lista (categorías, canales, episodios). */
@Composable
fun ListRow(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    selected: Boolean = false,
    onFocus: (() -> Unit)? = null,
    content: @Composable RowScope.(focused: Boolean) -> Unit,
) {
    Focusable(onClick, modifier.fillMaxWidth(), shape = RoundedCornerShape(10.dp), selected = selected, focusScale = 1.02f, onFocus = onFocus) { focused ->
        Row(Modifier.padding(horizontal = 12.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            content(focused)
        }
    }
}

@Composable
fun Loading(modifier: Modifier = Modifier) {
    Box(modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = AstralColors.Accent) }
}

@Composable
fun Message(title: String, body: String? = null, modifier: Modifier = Modifier, actions: @Composable RowScope.() -> Unit = {}) {
    Box(modifier.fillMaxSize().padding(32.dp), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(title, fontSize = 22.sp, fontWeight = FontWeight.Bold, color = AstralColors.Text, textAlign = TextAlign.Center)
            if (body != null) Text(body, fontSize = 16.sp, color = AstralColors.Muted, textAlign = TextAlign.Center)
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.padding(top = 8.dp)) { actions() }
        }
    }
}

@Composable
fun BrandMark(name: String, size: Int = 28) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Image(
            painter = painterResource(R.drawable.astral_logo),
            contentDescription = name,
            contentScale = ContentScale.Fit,
            modifier = Modifier.size((size + 10).dp),
        )
        val base = if (name.endsWith("TV")) name.dropLast(2) else name
        Row {
            Text(base, color = AstralColors.Text, fontSize = size.sp, fontWeight = FontWeight.Bold)
            if (name.endsWith("TV")) Text("TV", color = AstralColors.Accent, fontSize = size.sp, fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
fun SectionTitle(text: String, modifier: Modifier = Modifier) {
    Text(text, fontSize = 18.sp, fontWeight = FontWeight.SemiBold, color = AstralColors.Text, modifier = modifier.padding(vertical = 8.dp))
}

fun fmtTime(totalS: Int): String {
    val h = totalS / 3600; val m = (totalS % 3600) / 60; val s = totalS % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%d:%02d".format(m, s)
}

