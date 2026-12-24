package pe.vozcaja.pos.ui.history

import android.app.DatePickerDialog
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import pe.vozcaja.pos.core.export.ReportExportHelper
import pe.vozcaja.pos.core.rubric.RubricCatalog
import pe.vozcaja.pos.core.whatsapp.WhatsappShareHelper
import pe.vozcaja.pos.data.model.Store
import pe.vozcaja.pos.data.repository.FirestoreRepository
import pe.vozcaja.pos.ui.theme.WhatsappGreen
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HistoryScreen(
    store: Store?,
    repository: FirestoreRepository = remember { FirestoreRepository() }
) {
    val activeStore = store ?: return
    val context = LocalContext.current
    val rubric = remember(activeStore.rubricId, activeStore.category) {
        RubricCatalog.resolveForStore(activeStore.rubricId, activeStore.category)
    }
    val staffShortLabel = remember(rubric) { rubric.labelStaff.split(" / ").firstOrNull() ?: "Cajero" }

    val sales by remember(activeStore.id) { repository.observeStoreSales(activeStore.id) }
        .collectAsState(initial = emptyList())
    val shifts by remember(activeStore.id) { repository.observeStoreShifts(activeStore.id) }
        .collectAsState(initial = emptyList())

    var rangeMode by remember { mutableIntStateOf(1) } // 0=Hoy, 1=Semana, 2=Mes, 3=Fechas
    var subTab by remember { mutableIntStateOf(0) } // 0=Ventas, 1=Por cajero, 2=Turnos
    var staffFilter by remember { mutableStateOf("all") }
    var staffMenuOpen by remember { mutableStateOf(false) }
    var exportFeedback by remember { mutableStateOf<String?>(null) }

    val nowCal = remember { Calendar.getInstance() }
    var customFromMs by remember {
        mutableLongStateOf(Calendar.getInstance().apply { add(Calendar.DAY_OF_YEAR, -7) }.timeInMillis)
    }
    var customToMs by remember { mutableLongStateOf(nowCal.timeInMillis) }

    val dateFmt = remember { SimpleDateFormat("dd/MM/yyyy", Locale("es", "PE")) }
    val dateTimeFmt = remember { SimpleDateFormat("dd MMM HH:mm", Locale("es", "PE")) }

    val (startMs, endMs, label) = remember(rangeMode, customFromMs, customToMs) {
        val end = Calendar.getInstance().apply {
            if (rangeMode == 3) timeInMillis = customToMs
            set(Calendar.HOUR_OF_DAY, 23); set(Calendar.MINUTE, 59); set(Calendar.SECOND, 59); set(Calendar.MILLISECOND, 999)
        }.timeInMillis
        val start = Calendar.getInstance().apply {
            when (rangeMode) {
                0 -> {}
                1 -> add(Calendar.DAY_OF_YEAR, -6)
                2 -> set(Calendar.DAY_OF_MONTH, 1)
                else -> timeInMillis = customFromMs
            }
            set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
        }.timeInMillis
        val title = when (rangeMode) {
            0 -> "Hoy"
            1 -> "Últimos 7 días"
            2 -> "Este mes"
            else -> "${dateFmt.format(Date(start))} al ${dateFmt.format(Date(end))}"
        }
        Triple(start, end, title)
    }

    val staffOptions = remember(sales, shifts) {
        (sales.map { it.employeeName } + shifts.map { it.employeeName })
            .map { it.ifBlank { "Dueño" } }
            .distinct()
            .sorted()
    }

    val dateFilteredSales = remember(sales, startMs, endMs) {
        sales.filter {
            val ms = it.createdAt?.toDate()?.time ?: System.currentTimeMillis()
            ms in startMs..endMs
        }
    }
    val filteredSales = remember(dateFilteredSales, staffFilter) {
        if (staffFilter == "all") dateFilteredSales
        else dateFilteredSales.filter { it.employeeName.ifBlank { "Dueño" } == staffFilter }
    }
    val filteredShifts = remember(shifts, startMs, endMs, staffFilter) {
        shifts.filter {
            val ms = it.openedAt?.toDate()?.time ?: System.currentTimeMillis()
            val matchStaff = staffFilter == "all" || it.employeeName.ifBlank { "Dueño" } == staffFilter
            ms in startMs..endMs && matchStaff
        }
    }
    val cashierSummary = remember(dateFilteredSales) {
        ReportExportHelper.buildCashierSummary(dateFilteredSales)
    }
    val total = filteredSales.sumOf { it.amount }
    val avg = if (filteredSales.isNotEmpty()) total / filteredSales.size else 0.0

    fun pickDate(initialMs: Long, onPicked: (Long) -> Unit) {
        val cal = Calendar.getInstance().apply { timeInMillis = initialMs }
        DatePickerDialog(
            context,
            { _, year, month, day ->
                val out = Calendar.getInstance().apply { set(year, month, day) }
                onPicked(out.timeInMillis)
            },
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH),
            cal.get(Calendar.DAY_OF_MONTH)
        ).show()
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .padding(horizontal = 18.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("Historial", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                Text(label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                OutlinedButton(
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.weight(1f),
                    onClick = {
                        exportFeedback = ReportExportHelper.exportSalesCsv(
                            context = context,
                            storeName = activeStore.name,
                            storeCode = activeStore.code,
                            periodLabel = label,
                            staffLabel = staffShortLabel,
                            staffFilterLabel = if (staffFilter == "all") "Todos" else staffFilter,
                            sales = filteredSales,
                            summary = cashierSummary
                        )
                    }
                ) { Text("Excel") }
                OutlinedButton(
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.weight(1f),
                    onClick = {
                        exportFeedback = ReportExportHelper.exportSalesPdf(
                            context = context,
                            storeName = activeStore.name,
                            storeCode = activeStore.code,
                            periodLabel = label,
                            staffLabel = staffShortLabel,
                            staffFilterLabel = if (staffFilter == "all") "Todos" else staffFilter,
                            sales = filteredSales,
                            summary = cashierSummary
                        )
                    }
                ) { Text("PDF") }
                Button(
                    colors = ButtonDefaults.buttonColors(containerColor = WhatsappGreen),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.weight(1f),
                    onClick = {
                        val summary = "*Reporte ${activeStore.name}* (${activeStore.code})\n" +
                            "Periodo: $label\n" +
                            "Total: ${String.format(Locale("es", "PE"), "S/ %.2f", total)}\n" +
                            "Ventas: ${filteredSales.size} · Prom: ${String.format(Locale("es", "PE"), "S/ %.2f", avg)}"
                        WhatsappShareHelper.openWhatsappChat(context, activeStore.whatsapp, summary)
                    }
                ) { Text("WhatsApp") }
            }
        }

        exportFeedback?.let {
            Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary)
        }

        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
            listOf("Hoy", "Semana", "Mes", "Fechas").forEachIndexed { idx, txt ->
                if (rangeMode == idx) {
                    Button(onClick = { rangeMode = idx }, modifier = Modifier.weight(1f)) { Text(txt) }
                } else {
                    OutlinedButton(onClick = { rangeMode = idx }, modifier = Modifier.weight(1f)) { Text(txt) }
                }
            }
        }

        if (rangeMode == 3) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                OutlinedButton(onClick = { pickDate(customFromMs) { customFromMs = it } }, modifier = Modifier.weight(1f)) {
                    Text("Desde: ${dateFmt.format(Date(customFromMs))}")
                }
                OutlinedButton(onClick = { pickDate(customToMs) { customToMs = it } }, modifier = Modifier.weight(1f)) {
                    Text("Hasta: ${dateFmt.format(Date(customToMs))}")
                }
            }
        }

        if (staffOptions.size > 1) {
            ExposedDropdownMenuBox(
                expanded = staffMenuOpen,
                onExpandedChange = { staffMenuOpen = !staffMenuOpen }
            ) {
                OutlinedTextField(
                    value = if (staffFilter == "all") "Todos (${rubric.labelStaff})" else staffFilter,
                    onValueChange = {},
                    readOnly = true,
                    singleLine = true,
                    label = { Text("Filtrar por ${staffShortLabel.lowercase()}") },
                    trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = staffMenuOpen) },
                    modifier = Modifier.menuAnchor().fillMaxWidth()
                )
                ExposedDropdownMenu(
                    expanded = staffMenuOpen,
                    onDismissRequest = { staffMenuOpen = false }
                ) {
                    DropdownMenuItem(
                        text = { Text("Todos (${rubric.labelStaff})") },
                        onClick = { staffFilter = "all"; staffMenuOpen = false }
                    )
                    staffOptions.forEach { name ->
                        DropdownMenuItem(
                            text = { Text(name) },
                            onClick = { staffFilter = name; staffMenuOpen = false }
                        )
                    }
                }
            }
        }

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            Card(
                shape = RoundedCornerShape(14.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer),
                modifier = Modifier.weight(1.2f)
            ) {
                Column(modifier = Modifier.padding(10.dp)) {
                    Text("Total", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onPrimaryContainer)
                    Text(String.format(Locale("es", "PE"), "S/ %.2f", total), fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
                }
            }
            Card(
                shape = RoundedCornerShape(14.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                modifier = Modifier.weight(0.8f)
            ) {
                Column(modifier = Modifier.padding(10.dp)) {
                    Text("Ventas", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text("${filteredSales.size}", fontWeight = FontWeight.Bold)
                }
            }
            Card(
                shape = RoundedCornerShape(14.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                modifier = Modifier.weight(1f)
            ) {
                Column(modifier = Modifier.padding(10.dp)) {
                    Text("Promedio", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(String.format(Locale("es", "PE"), "S/ %.2f", avg), fontWeight = FontWeight.Bold)
                }
            }
        }

        TabRow(selectedTabIndex = subTab) {
            Tab(selected = subTab == 0, onClick = { subTab = 0 }, text = { Text("Ventas (${filteredSales.size})") })
            Tab(selected = subTab == 1, onClick = { subTab = 1 }, text = { Text("Por ${staffShortLabel.lowercase()}") })
            Tab(selected = subTab == 2, onClick = { subTab = 2 }, text = { Text("Turnos (${filteredShifts.size})") })
        }

        LazyColumn(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            when (subTab) {
                0 -> items(filteredSales, key = { it.id }) { sale ->
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(sale.itemName, fontWeight = FontWeight.Medium)
                            Text(
                                "${sale.employeeName} · ${sale.createdAt?.toDate()?.let { dateTimeFmt.format(it) }.orEmpty()}",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Text(String.format(Locale("es", "PE"), "S/ %.2f", sale.amount), fontWeight = FontWeight.SemiBold)
                    }
                    HorizontalDivider(modifier = Modifier.padding(top = 6.dp))
                }
                1 -> items(cashierSummary, key = { it.employeeName }) { row ->
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(row.employeeName, fontWeight = FontWeight.Medium)
                                Text(
                                    "${row.saleCount} ventas · ${String.format(Locale.US, "%.0f%%", row.sharePct)} del total",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                            Text(String.format(Locale("es", "PE"), "S/ %.2f", row.totalAmount), fontWeight = FontWeight.Bold)
                        }
                        LinearProgressIndicator(
                            progress = { (row.sharePct / 100.0).toFloat().coerceIn(0f, 1f) },
                            modifier = Modifier.fillMaxWidth()
                        )
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                            TextButton(onClick = {
                                staffFilter = row.employeeName
                                subTab = 0
                            }) { Text("Ver sus ventas") }
                        }
                    }
                    HorizontalDivider()
                }
                else -> items(filteredShifts, key = { it.id }) { sh ->
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(sh.employeeName, fontWeight = FontWeight.Medium)
                            Text(
                                text = "${sh.saleCount} ventas · " + when {
                                    sh.closedAt == null -> "Abierto"
                                    sh.sentWhatsapp -> "Enviado WhatsApp"
                                    else -> "Cerrado sin WhatsApp"
                                },
                                style = MaterialTheme.typography.bodySmall,
                                color = if (sh.closedAt != null && !sh.sentWhatsapp) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Text(String.format(Locale("es", "PE"), "S/ %.2f", sh.totalSales), fontWeight = FontWeight.SemiBold)
                    }
                    HorizontalDivider(modifier = Modifier.padding(top = 6.dp))
                }
            }
        }
    }
}
