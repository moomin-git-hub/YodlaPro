package uz.yodla.app.ui.components

import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * Deck / folder / category icons — vector icons instead of emoji (same keys as the web app).
 * A cover is "i:<key>" or "t:<XX>" (2-letter badge); old emoji covers are mapped to the closest icon.
 */
val COVER_ICONS: Map<String, ImageVector> = mapOf(
    "book" to Icons.Rounded.MenuBook, "brain" to Icons.Rounded.Psychology, "language" to Icons.Rounded.Translate, "flask" to Icons.Rounded.Science,
    "microscope" to Icons.Rounded.Biotech, "globe" to Icons.Rounded.Public, "landmark" to Icons.Rounded.AccountBalance, "code" to Icons.Rounded.Code,
    "calc" to Icons.Rounded.Calculate, "hotel" to Icons.Rounded.Hotel, "plane" to Icons.Rounded.Flight, "health" to Icons.Rounded.MedicalServices,
    "cap" to Icons.Rounded.School, "palette" to Icons.Rounded.Palette, "music" to Icons.Rounded.MusicNote, "trophy" to Icons.Rounded.EmojiEvents,
    "bulb" to Icons.Rounded.Lightbulb, "chart" to Icons.Rounded.TrendingUp, "chef" to Icons.Rounded.Restaurant, "mosque" to Icons.Rounded.Mosque,
    "scroll" to Icons.Rounded.HistoryEdu, "heart" to Icons.Rounded.Favorite, "folder" to Icons.Rounded.Folder, "library" to Icons.Rounded.LocalLibrary,
    "briefcase" to Icons.Rounded.Work, "star" to Icons.Rounded.Star, "fire" to Icons.Rounded.LocalFireDepartment, "sparkles" to Icons.Rounded.AutoAwesome,
    "box" to Icons.Rounded.Inventory2, "mic" to Icons.Rounded.Mic, "camera" to Icons.Rounded.PhotoCamera, "car" to Icons.Rounded.DirectionsCar,
    "gym" to Icons.Rounded.FitnessCenter, "leaf" to Icons.Rounded.Eco, "atom" to Icons.Rounded.Hub, "pen" to Icons.Rounded.Edit,
    "game" to Icons.Rounded.SportsEsports, "law" to Icons.Rounded.Gavel, "city" to Icons.Rounded.LocationCity, "coffee" to Icons.Rounded.Coffee,
    "rocket" to Icons.Rounded.RocketLaunch, "target" to Icons.Rounded.TrackChanges, "map" to Icons.Rounded.Map, "audio" to Icons.Rounded.Headphones,
    "film" to Icons.Rounded.Movie, "shapes" to Icons.Rounded.Category,
)
/** Covers offered in the deck editor (same list as web). */
val COVERS = listOf("i:book", "i:language", "t:EN", "t:UZ", "t:RU", "i:brain", "i:cap", "i:flask", "i:atom", "i:globe", "i:landmark", "i:code",
    "i:calc", "i:chart", "i:briefcase", "i:hotel", "i:plane", "i:health", "i:law", "i:palette", "i:music", "i:film", "i:chef", "i:mosque", "i:scroll",
    "i:pen", "i:bulb", "i:target", "i:gym", "i:leaf", "i:car", "i:game")
val FOLDER_ICONS = listOf("i:folder", "i:library", "i:language", "i:cap", "i:flask", "i:briefcase", "i:hotel", "i:health", "i:code", "i:globe", "i:star", "i:fire")
val CATEGORY_ICONS = mapOf("general" to "i:sparkles", "languages" to "i:language", "science" to "i:microscope", "history" to "i:landmark", "geography" to "i:globe",
    "tech" to "i:code", "math" to "i:calc", "business" to "i:briefcase", "medicine" to "i:health", "exam" to "i:cap", "arts" to "i:palette", "other" to "i:box")

private val EMOJI = mapOf(
    "📘" to "i:book", "📖" to "i:book", "📚" to "i:library", "🧠" to "i:brain", "🗣️" to "i:language", "🗣" to "i:language", "🇬🇧" to "t:EN", "🇺🇸" to "t:EN",
    "🇺🇿" to "t:UZ", "🇷🇺" to "t:RU", "🇩🇪" to "t:DE", "🇫🇷" to "t:FR", "🇪🇸" to "t:ES", "🇹🇷" to "t:TR", "🇰🇷" to "t:KO", "🇯🇵" to "t:JA", "🇨🇳" to "t:ZH",
    "🇸🇦" to "t:AR", "🔬" to "i:microscope", "🧪" to "i:flask", "🌍" to "i:globe", "🌎" to "i:globe", "🌏" to "i:globe", "🏛️" to "i:landmark", "🏛" to "i:landmark",
    "💻" to "i:code", "➗" to "i:calc", "🏨" to "i:hotel", "✈️" to "i:plane", "🩺" to "i:health", "🎓" to "i:cap", "🎨" to "i:palette", "🎵" to "i:music",
    "⚽" to "i:trophy", "💡" to "i:bulb", "📈" to "i:chart", "🍳" to "i:chef", "🕌" to "i:mosque", "📜" to "i:scroll", "📁" to "i:folder", "💼" to "i:briefcase",
    "⭐" to "i:star", "🔥" to "i:fire", "✨" to "i:sparkles", "📦" to "i:box", "❤️" to "i:heart", "🚀" to "i:rocket", "🎯" to "i:target", "🗺️" to "i:map", "🎧" to "i:audio",
)
fun coverKey(cover: String?, fallback: String = "i:book"): String {
    val c = cover.orEmpty().trim()
    if (c.isEmpty()) return fallback
    if (c.startsWith("i:")) return if (COVER_ICONS.containsKey(c.drop(2))) c else fallback
    if (c.startsWith("t:")) return "t:" + c.drop(2).take(2).uppercase()
    return EMOJI[c] ?: EMOJI[c.replace("️", "")] ?: fallback
}

/** Draws a cover / folder / category icon. */
@Composable
fun CoverGlyph(cover: String?, size: Dp = 24.dp, tint: Color = Color.White, fallback: String = "i:book", modifier: Modifier = Modifier) {
    val k = coverKey(cover, fallback)
    if (k.startsWith("t:")) Text(k.drop(2), modifier, color = tint, fontWeight = FontWeight.ExtraBold, fontSize = (size.value * 0.72f).sp, letterSpacing = (-0.5).sp)
    else Icon(COVER_ICONS[k.drop(2)] ?: Icons.Rounded.MenuBook, null, modifier.size(size), tint = tint)
}
