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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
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
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import pe.vozcaja.pos.core.export.ReportExportHelper
import pe.vozcaja.pos.core.rubric.RubricCatalog
import pe.vozcaja.pos.core.whatsapp.WhatsappShareHelper
import pe.vozcaja.pos.data.model.Expense
import pe.vozcaja.pos.data.model.Sale
import pe.vozcaja.pos.data.model.Store
import pe.vozcaja.pos.data.repository.FirestoreRepository
import pe.vozcaja.pos.ui.theme.WhatsappGreen
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

private sealed class HistoryMovementRow(val sortMs: Long) {
    data class SaleItem(val sale: Sale, val ts: Long) : HistoryMovementRow(ts)
    data class ExpenseItem(val expense: Expense, val ts: Long) : HistoryMovementRow(ts)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HistoryScreen(
    store: Store?,
    repository: FirestoreRepository = remember { FirestoreRepository() }
) {
    val activeStore = store ?: return
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val rubric = remember(activeStore.rubricId, activeStore.category) {
        RubricCatalog.resolveForStore(activeStore.rubricId, activeStore.category)
    }
    val staffShortLabel = remember(rubric) { rubric.labelStaff.split(" / ").firstOrNull() ?: "Cajero" }

    val sales by remember(activeStore.id) { repository.observeStoreSales(activeStore.id) }
        .collectAsState(initial = emptyList())
    val expenses by remember(activeStore.id) { repository.observeStoreExpenses(activeStore.id, isOwner = true) }
        .collectAsState(initial = emptyList())
    val shifts by remember(activeStore.id) { repository.observeStoreShifts(activeStore.id) }
        .collectAsState(initial = emptyList())

    var rangeMode by remember { mutableIntStateOf(1) } // 0=Hoy, 1=Semana, 2=Mes, 3=Fechas
    var movementFilter by remember { mutableIntStateOf(0) } // 0=Todos, 1=Ingresos, 2=Egresos
    var subTab by remember { mutableIntStateOf(0) } // 0=Movimientos, 1=Por cajero, 2=Turnos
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

    val staffOptions = remember(sales, expenses, shifts) {
        (sales.map { it.employeeName } + expenses.map { it.employeeName } + shifts.map { it.employeeName })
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
    val filteredExpenses = remember(expenses, startMs, endMs, staffFilter) {
        expenses.filter {
            val ms = it.createdAt?.toDate()?.time ?: System.currentTimeMillis()
            val matchStaff = staffFilter == "all" || it.employeeName.ifBlank { "Dueño" } == staffFilter
            ms in startMs..endMs && matchStaff
        }
    }
    val filteredShifts = remember(shifts, startMs, endMs, staffFilter) {
        shifts.filter {
            val ms = it.openedAt?.toDate()?.time ?: System.currentTimeMillis()
            val matchStaff = staffFilter == "all" || it.employeeName.ifBlank { "Dueño" } == staffFilter
            ms in startMs..endMs && matchStaff
        }
    }

    val movementRows = remember(filteredSales, filteredExpenses, movementFilter) {
        val list = mutableListOf<HistoryMovementRow>()
        if (movementFilter == 0 || movementFilter == 1) {
            filteredSales.forEach { s -> list.add(HistoryMovementRow.SaleItem(s, s.createdAt?.toDate()?.time ?: 0L)) }
        }
        if (movementFilter == 0 || movementFilter == 2) {
            filteredExpenses.forEach { e -> list.add(HistoryMovementRow.ExpenseItem(e, e.createdAt?.toDate()?.time ?: 0L)) }
        }
        list.sortedByDescending { it.sortMs }
    }

    val cashierSummary = remember(dateFilteredSales) {
        ReportExportHelper.buildCashierSummary(dateFilteredSales)
    }
    val totalIncome = filteredSales.sumOf { it.amount }
    val totalExpenses = filteredExpenses.sumOf { it.amount }
    val netBalance = totalIncome - totalExpenses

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
                            summary = cashierSummary,
                            expenses = filteredExpenses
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
                            summary = cashierSummary,
                            expenses = filteredExpenses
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
                            "Ingresos (${filteredSales.size}): +${String.format(Locale("es", "PE"), "S/ %.2f", totalIncome)}\n" +
                            "Egresos (${filteredExpenses.size}): -${String.format(Locale("es", "PE"), "S/ %.2f", totalExpenses)}\n" +
                            "Balance neto: *${String.format(Locale("es", "PE"), "S/ %.2f", netBalance)}*"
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

        // KPIs separados: Ingresos | Egresos | Balance neto
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            Card(
                shape = RoundedCornerShape(14.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer),
                modifier = Modifier.weight(1f)
            ) {
                Column(modifier = Modifier.padding(10.dp)) {
                    Text("Ingresos (${filteredSales.size})", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onPrimaryContainer)
                    Text(String.format(Locale("es", "PE"), "S/ %.2f", totalIncome), fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
                }
            }
            Card(
                shape = RoundedCornerShape(14.dp),
                colors = CardDefaults.cardColors(containerColor = Color(0xFFFEE2E2)),
                modifier = Modifier.weight(1f)
            ) {
                Column(modifier = Modifier.padding(10.dp)) {
                    Text("Egresos (${filteredExpenses.size})", style = MaterialTheme.typography.labelSmall, color = Color(0xFF991B1B))
                    Text(String.format(Locale("es", "PE"), "-S/ %.2f", totalExpenses), fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.error)
                }
            }
            Card(
                shape = RoundedCornerShape(14.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                modifier = Modifier.weight(1f)
            ) {
                Column(modifier = Modifier.padding(10.dp)) {
                    Text("Balance neto", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(String.format(Locale("es", "PE"), "S/ %.2f", netBalance), fontWeight = FontWeight.Bold)
                }
            }
        }

        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
            FilterChip(
                selected = movementFilter == 0,
                onClick = { movementFilter = 0 },
                label = { Text("Todos", style = MaterialTheme.typography.labelSmall) },
                modifier = Modifier.weight(1f)
            )
            FilterChip(
                selected = movementFilter == 1,
                onClick = { movementFilter = 1 },
                label = { Text("Ingresos", style = MaterialTheme.typography.labelSmall) },
                modifier = Modifier.weight(1f)
            )
            FilterChip(
                selected = movementFilter == 2,
                onClick = { movementFilter = 2 },
                label = { Text("Egresos", style = MaterialTheme.typography.labelSmall) },
                modifier = Modifier.weight(1f)
            )
        }

        TabRow(selectedTabIndex = subTab) {
            val movTitle = when (movementFilter) {
                1 -> "Ingresos (${filteredSales.size})"
                2 -> "Egresos (${filteredExpenses.size})"
                else -> "Mov. (${filteredSales.size + filteredExpenses.size})"
            }
            Tab(selected = subTab == 0, onClick = { subTab = 0 }, text = { Text(movTitle) })
            Tab(selected = subTab == 1, onClick = { subTab = 1 }, text = { Text("Por ${staffShortLabel.lowercase()}") })
            Tab(selected = subTab == 2, onClick = { subTab = 2 }, text = { Text("Turnos (${filteredShifts.size})") })
        }

        LazyColumn(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            when (subTab) {
                0 -> items(
                    items = movementRows,
                    key = { row ->
                        when (row) {
                            is HistoryMovementRow.SaleItem -> "hs_" + row.sale.id.ifBlank { "${row.ts}_${row.sale.itemName}" }
                            is HistoryMovementRow.ExpenseItem -> "he_" + row.expense.id.ifBlank { "${row.ts}_${row.expense.description}" }
                        }
                    }
                ) { row ->
                    when (row) {
                        is HistoryMovementRow.SaleItem -> {
                            val sale = row.sale
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(sale.itemName, fontWeight = FontWeight.Medium)
                                    Text(
                                        "Ingreso · ${sale.employeeName} · ${sale.createdAt?.toDate()?.let { dateTimeFmt.format(it) }.orEmpty()}",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                Text(
                                    text = String.format(Locale("es", "PE"), "+S/ %.2f", sale.amount),
                                    fontWeight = FontWeight.SemiBold,
                                    color = MaterialTheme.colorScheme.primary
                                )
                            }
                            HorizontalDivider(modifier = Modifier.padding(top = 6.dp))
                        }
                        is HistoryMovementRow.ExpenseItem -> {
                            val exp = row.expense
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(exp.description, fontWeight = FontWeight.Medium, color = Color(0xFF7F1D1D))
                                    Text(
                                        "Egreso · ${exp.category} (${exp.paymentSource}) · ${exp.employeeName} · ${exp.createdAt?.toDate()?.let { dateTimeFmt.format(it) }.orEmpty()}",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = Color(0xFF991B1B)
                                    )
                                }
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Text(
                                        text = String.format(Locale("es", "PE"), "-S/ %.2f", exp.amount),
                                        fontWeight = FontWeight.SemiBold,
                                        color = MaterialTheme.colorScheme.error
                                    )
                                    IconButton(
                                        onClick = { scope.launch { repository.deleteExpense(activeStore.id, exp) } },
                                        modifier = Modifier.size(32.dp)
                                    ) {
                                        Icon(
                                            imageVector = Icons.Default.Delete,
                                            contentDescription = "Borrar egreso",
                                            tint = MaterialTheme.colorScheme.error,
                                            modifier = Modifier.size(16.dp)
                                        )
                                    }
                                }
                            }
                            HorizontalDivider(modifier = Modifier.padding(top = 6.dp))
                        }
                    }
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
                            }) { Text("Ver sus movimientos") }
                        }
                    }
                    HorizontalDivider()
                }
                else -> items(filteredShifts, key = { it.id }) { sh ->
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(sh.employeeName, fontWeight = FontWeight.Medium)
                            Text(
                                text = "${sh.saleCount} vts / ${sh.expenseCount} egr · " + when {
                                    sh.closedAt == null -> "Abierto"
                                    sh.sentWhatsapp -> "Enviado WhatsApp"
                                    else -> "Cerrado sin WhatsApp"
                                },
                                style = MaterialTheme.typography.bodySmall,
                                color = if (sh.closedAt != null && !sh.sentWhatsapp) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Column(horizontalAlignment = Alignment.End) {
                            Text(String.format(Locale("es", "PE"), "+S/ %.2f", sh.totalSales), fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.primary)
                            if (sh.totalExpenses > 0) {
                                Text(String.format(Locale("es", "PE"), "-S/ %.2f", sh.totalExpenses), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                            }
                        }
                    }
                    HorizontalDivider(modifier = Modifier.padding(top = 6.dp))
                }
            }
        }
    }
}
