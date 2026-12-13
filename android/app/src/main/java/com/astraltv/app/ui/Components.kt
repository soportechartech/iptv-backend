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
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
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
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.SubcomposeAsyncImage
import com.astraltv.app.R

/**
 * Elemento seleccionable con control remoto (flechas + OK) o toque.
 * Al enfocarse escala suavemente y enciende un halo violeta.
 */
@Composable
fun Focusable(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    shape: Shape = RoundedCornerShape(14.dp),
    selected: Boolean = false,
    focusScale: Float = 1.05f,
    showBorder: Boolean = false,
    onFocus: (() -> Unit)? = null,
    content: @Composable (focused: Boolean) -> Unit,
) {
    val src = remember { MutableInteractionSource() }
    val focused by src.collectIsFocusedAsState()
    if (focused && onFocus != null) androidx.compose.runtime.LaunchedEffect(Unit) { onFocus() }
    val scale by animateFloatAsState(if (focused) focusScale else 1f, label = "scale")
    val borderColor = when {
        focused -> AstralColors.Focus
        selected -> AstralColors.Accent
        showBorder -> AstralColors.Border
        else -> Color.Transparent
    }
    val borderWidth = when {
        focused -> 2.5.dp
        selected -> 1.5.dp
        showBorder -> 1.dp
        else -> 0.dp
    }
    Box(
        modifier
            .scale(scale)
            .clip(shape)
            .background(
                when {
                    focused -> AstralColors.Panel2
                    selected -> AstralColors.Accent.copy(alpha = 0.22f)
                    else -> Color.Transparent
                },
            )
            .border(borderWidth, borderColor, shape)
            .clickable(interactionSource = src, indication = null, onClick = onClick),
        propagateMinConstraints = true,
    ) { content(focused) }
}

/** Botón principal con degradado violeta, secundario con superficie sutil o peligro delineado. */
@Composable
fun AButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    primary: Boolean = true,
    danger: Boolean = false,
    compact: Boolean = false,
) {
    val shape = RoundedCornerShape(12.dp)
    Focusable(onClick, modifier, shape = shape, focusScale = 1.04f) { _ ->
        val bgModifier = when {
            danger -> Modifier
                .background(Color.Transparent, shape)
                .border(1.2.dp, AstralColors.Danger, shape)
            primary -> Modifier.background(AstralBrushes.primaryGradient, shape)
            else -> Modifier
                .background(AstralColors.Panel2, shape)
                .border(1.dp, AstralColors.Border, shape)
        }
        Box(
            bgModifier.padding(
                horizontal = if (compact) 14.dp else 20.dp,
                vertical = if (compact) 9.dp else 12.dp,
            ),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                text,
                color = when {
                    danger -> AstralColors.Danger
                    primary -> Color.White
                    else -> AstralColors.Text
                },
                fontWeight = FontWeight.Bold,
                fontSize = if (compact) 13.sp else 15.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

/** Sello compacto "● EN VIVO" para tarjetas y filas de televisión en directo. */
@Composable
fun LiveBadge(modifier: Modifier = Modifier) {
    Row(
        modifier
            .clip(RoundedCornerShape(999.dp))
            .background(AstralColors.Live)
            .padding(horizontal = 7.dp, vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Box(Modifier.size(5.dp).clip(CircleShape).background(Color.White))
        Text("EN VIVO", color = Color.White, fontSize = 9.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = 0.5.sp)
    }
}

/** Etiqueta tipo píldora para metadatos, géneros, reparto y estados. */
@Composable
fun PillBadge(
    text: String,
    modifier: Modifier = Modifier,
    accent: Boolean = false,
    ok: Boolean = false,
) {
    val bg = when {
        ok -> AstralColors.Ok.copy(alpha = 0.18f)
        accent -> AstralColors.Accent.copy(alpha = 0.24f)
        else -> AstralColors.Panel2
    }
    val fg = when {
        ok -> AstralColors.Ok
        accent -> AstralColors.Text
        else -> AstralColors.Muted
    }
    Box(
        modifier
            .clip(RoundedCornerShape(999.dp))
            .background(bg)
            .border(1.dp, if (accent) AstralColors.Accent.copy(alpha = 0.5f) else AstralColors.Border, RoundedCornerShape(999.dp))
            .padding(horizontal = 10.dp, vertical = 4.dp),
    ) {
        Text(text, color = fg, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** Buscador estilizado tipo píldora integrado en TV en vivo, Películas y Series. */
@Composable
fun SearchPill(
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    countText: String? = null,
    modifier: Modifier = Modifier,
) {
    val shape = RoundedCornerShape(14.dp)
    Row(
        modifier
            .fillMaxWidth()
            .clip(shape)
            .background(AstralColors.Panel)
            .border(1.dp, if (value.isNotEmpty()) AstralColors.Accent else AstralColors.Border, shape)
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Icon(Icons.Filled.Search, contentDescription = null, tint = AstralColors.Muted, modifier = Modifier.size(18.dp))
        Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
            if (value.isEmpty()) {
                Text(placeholder, color = AstralColors.Muted, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            BasicTextField(
                value = value,
                onValueChange = onValueChange,
                singleLine = true,
                textStyle = TextStyle(color = AstralColors.Text, fontSize = 14.sp, fontWeight = FontWeight.Medium),
                cursorBrush = SolidColor(AstralColors.Accent),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                modifier = Modifier.fillMaxWidth(),
            )
        }
        if (value.isNotEmpty()) {
            Focusable(onClick = { onValueChange("") }, shape = CircleShape, focusScale = 1.08f) {
                Box(Modifier.size(26.dp).clip(CircleShape).background(AstralColors.Panel2), contentAlignment = Alignment.Center) {
                    Icon(Icons.Filled.Close, contentDescription = "Limpiar búsqueda", tint = AstralColors.Text, modifier = Modifier.size(14.dp))
                }
            }
        } else if (!countText.isNullOrBlank()) {
            Box(
                Modifier
                    .clip(RoundedCornerShape(999.dp))
                    .background(AstralColors.Panel2)
                    .padding(horizontal = 9.dp, vertical = 3.dp),
            ) {
                Text(countText, color = AstralColors.Accent, fontSize = 11.sp, fontWeight = FontWeight.Bold)
            }
        }
    }
}

@Composable
fun Logo(url: String?, title: String, modifier: Modifier = Modifier, contentScale: ContentScale = ContentScale.Crop) {
    val placeholder = @Composable {
        Box(
            Modifier
                .fillMaxSize()
                .background(
                    Brush.linearGradient(
                        listOf(
                            AstralColors.Panel3,
                            AstralColors.Accent2.copy(alpha = 0.55f),
                            AstralColors.Panel,
                        ),
                    ),
                ),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                title.take(22),
                color = AstralColors.Text,
                fontSize = 13.sp,
                fontWeight = FontWeight.Bold,
                textAlign = TextAlign.Center,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(8.dp),
            )
        }
    }
    if (url.isNullOrBlank()) Box(modifier) { placeholder() }
    else SubcomposeAsyncImage(
        model = url, contentDescription = title, contentScale = contentScale, modifier = modifier,
        loading = { placeholder() }, error = { placeholder() },
    )
}

/** Póster vertical 2:3 para películas y series con puntaje TMDB, etiqueta opcional, degradado y progreso. */
@Composable
fun PosterCard(
    title: String,
    logo: String?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    width: Dp? = 132.dp,
    year: String? = null,
    rating: String? = null,
    badge: String? = null,
    progress: Float = 0f,
    onFocus: (() -> Unit)? = null,
) {
    val cardMod = if (width != null) modifier.width(width) else modifier.fillMaxWidth()
    val shape = RoundedCornerShape(14.dp)
    Focusable(onClick, cardMod, shape = shape, focusScale = 1.05f, onFocus = onFocus) { focused ->
        Box(
            Modifier
                .fillMaxWidth()
                .aspectRatio(2f / 3f)
                .clip(shape)
                .border(1.dp, if (focused) AstralColors.Focus else AstralColors.Border, shape),
        ) {
            Logo(logo, title, Modifier.fillMaxSize())
            Box(Modifier.fillMaxSize().background(AstralBrushes.cardScrim))
            if (!badge.isNullOrBlank()) {
                Box(
                    Modifier
                        .align(Alignment.TopStart)
                        .padding(6.dp)
                        .clip(RoundedCornerShape(7.dp))
                        .background(AstralBrushes.primaryGradient)
                        .padding(horizontal = 6.dp, vertical = 2.dp),
                ) {
                    Text(badge, color = Color.White, fontSize = 10.sp, fontWeight = FontWeight.Bold, maxLines = 1)
                }
            }
            if (!rating.isNullOrBlank()) {
                Box(
                    Modifier
                        .align(Alignment.TopEnd)
                        .padding(6.dp)
                        .clip(RoundedCornerShape(7.dp))
                        .background(Color(0xB3000000))
                        .padding(horizontal = 6.dp, vertical = 2.dp),
                ) {
                    Text("★ $rating", color = Color.White, fontSize = 10.sp, fontWeight = FontWeight.Bold, maxLines = 1)
                }
            }
            Column(
                Modifier
                    .align(Alignment.BottomStart)
                    .fillMaxWidth()
                    .padding(start = 8.dp, end = 8.dp, bottom = if (progress > 0.01f) 10.dp else 8.dp),
            ) {
                Text(
                    title,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    fontSize = 12.sp,
                    lineHeight = 15.sp,
                    fontWeight = FontWeight.Bold,
                    color = Color.White,
                )
                if (!year.isNullOrBlank()) {
                    Text(year, fontSize = 10.sp, color = Color(0xCCFFFFFF), maxLines = 1)
                }
            }
            if (progress > 0.01f) {
                Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().height(4.dp).background(Color(0x99000000)))
                Box(
                    Modifier
                        .align(Alignment.BottomStart)
                        .fillMaxWidth(progress.coerceIn(0f, 1f))
                        .height(4.dp)
                        .clip(RoundedCornerShape(topEnd = 4.dp, bottomEnd = 4.dp))
                        .background(AstralColors.Accent),
                )
            }
        }
    }
}

/** Tarjeta horizontal 16:9 para canales en vivo con insignia EN VIVO y borde translúcido. */
@Composable
fun ChannelCard(title: String, logo: String?, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(14.dp)
    Focusable(onClick, modifier.width(172.dp), shape = shape, focusScale = 1.05f) { focused ->
        Column(Modifier.padding(4.dp)) {
            Box(
                Modifier
                    .fillMaxWidth()
                    .aspectRatio(16f / 9f)
                    .clip(RoundedCornerShape(12.dp))
                    .background(AstralColors.Panel2)
                    .border(1.dp, if (focused) AstralColors.Focus else AstralColors.Border, RoundedCornerShape(12.dp)),
                contentAlignment = Alignment.Center,
            ) {
                Logo(logo, title, Modifier.fillMaxSize().padding(12.dp), contentScale = ContentScale.Fit)
                LiveBadge(Modifier.align(Alignment.TopStart).padding(6.dp))
            }
            Text(
                title,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                color = if (focused) AstralColors.Text else AstralColors.Text.copy(alpha = 0.88f),
                modifier = Modifier.padding(top = 6.dp, start = 2.dp, end = 2.dp),
            )
        }
    }
}

/** Fila tipo tarjeta para categorías, canales y episodios. */
@Composable
fun ListRow(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    selected: Boolean = false,
    surface: Boolean = true,
    onFocus: (() -> Unit)? = null,
    content: @Composable RowScope.(focused: Boolean) -> Unit,
) {
    val shape = RoundedCornerShape(12.dp)
    Focusable(
        onClick = onClick,
        modifier = modifier.fillMaxWidth(),
        shape = shape,
        selected = selected,
        focusScale = 1.02f,
        showBorder = surface,
        onFocus = onFocus,
    ) { focused ->
        Row(
            Modifier
                .fillMaxWidth()
                .background(if (surface && !selected && !focused) AstralColors.Panel else Color.Transparent)
                .padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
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
            if (body != null) Text(body, fontSize = 15.sp, color = AstralColors.Muted, textAlign = TextAlign.Center)
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.padding(top = 8.dp)) { actions() }
        }
    }
}

@Composable
fun BrandMark(name: String, size: Int = 26) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
        Image(
            painter = painterResource(R.drawable.astral_logo),
            contentDescription = name,
            contentScale = ContentScale.Fit,
            modifier = Modifier.size((size + 10).dp),
        )
        val base = if (name.endsWith("TV")) name.dropLast(2) else name
        Row {
            Text(base, color = AstralColors.Text, fontSize = size.sp, fontWeight = FontWeight.ExtraBold)
            if (name.endsWith("TV")) Text("TV", color = AstralColors.Accent, fontSize = size.sp, fontWeight = FontWeight.ExtraBold)
        }
    }
}

@Composable
fun SectionTitle(text: String, modifier: Modifier = Modifier) {
    Row(modifier.padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Box(Modifier.width(4.dp).height(18.dp).clip(RoundedCornerShape(999.dp)).background(AstralBrushes.primaryGradient))
        Text(text, fontSize = 18.sp, fontWeight = FontWeight.Bold, color = AstralColors.Text)
    }
}

fun fmtTime(totalS: Int): String {
    val h = totalS / 3600; val m = (totalS % 3600) / 60; val s = totalS % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%d:%02d".format(m, s)
}
