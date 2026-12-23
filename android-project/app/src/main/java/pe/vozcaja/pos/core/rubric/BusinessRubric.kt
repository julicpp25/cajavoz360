package pe.vozcaja.pos.core.rubric

data class RubricColorOption(
    val id: String,
    val label: String,
    val accentHex: String,
    val softHex: String
)

data class BusinessRubric(
    val id: String,
    val category: String,
    val subCategories: List<String>,
    val accentHex: String,
    val softHex: String,
    val labelCatalog: String,
    val labelCatalogSingular: String,
    val labelStaff: String,
    val labelNote: String,
    val voiceExamples: List<String>,
    val defaultTrackStock: Boolean
)

object RubricCatalog {
    val colorPalette = listOf(
        RubricColorOption("emerald", "Esmeralda", "#0E7C5B", "#ECF7F3"),
        RubricColorOption("indigo", "Azul boutique", "#1D4E89", "#EEF4FB"),
        RubricColorOption("terracotta", "Terracota", "#C2410C", "#FFF1EB"),
        RubricColorOption("teal", "Turquesa", "#0F766E", "#ECFDFB"),
        RubricColorOption("plum", "Borgoña", "#7E2257", "#FBF0F6"),
        RubricColorOption("amber", "Ámbar", "#B45309", "#FEF6EB"),
        RubricColorOption("blue", "Azul digital", "#2563EB", "#EFF5FF"),
        RubricColorOption("slate", "Pizarra", "#475569", "#F1F5F9")
    )

    val all = listOf(
        BusinessRubric(
            id = "food_retail",
            category = "Alimentos y bebidas",
            subCategories = listOf("Bodega / Minimarket", "Frutería / Verdulería", "Panadería", "Carnicería / Avícola", "Licorería"),
            accentHex = "#0E7C5B",
            softHex = "#ECF7F3",
            labelCatalog = "Productos",
            labelCatalogSingular = "Producto",
            labelStaff = "Cajero",
            labelNote = "Presentación / Marca",
            voiceExamples = listOf("gaseosa tres litros, doce cincuenta", "arroz cinco kilos, veintidós soles", "pan y leche, nueve soles"),
            defaultTrackStock = true
        ),
        BusinessRubric(
            id = "fashion",
            category = "Moda y calzado",
            subCategories = listOf("Tienda de ropa", "Ropa deportiva", "Calzado / Zapatillas", "Accesorios / Bisutería", "Ropa interior"),
            accentHex = "#1D4E89",
            softHex = "#EEF4FB",
            labelCatalog = "Prendas",
            labelCatalogSingular = "Prenda",
            labelStaff = "Vendedor",
            labelNote = "Talla / Color",
            voiceExamples = listOf("buzo negro, ochenta soles", "dos polos, sesenta soles", "zapatilla urbana, ciento cuarenta"),
            defaultTrackStock = true
        ),
        BusinessRubric(
            id = "restaurant",
            category = "Comida y bebidas listas",
            subCategories = listOf("Restaurante / Menú", "Juguería / Sanguchería", "Pollería / Chifa", "Postres / Cafetería"),
            accentHex = "#C2410C",
            softHex = "#FFF1EB",
            labelCatalog = "Carta",
            labelCatalogSingular = "Plato",
            labelStaff = "Mozo",
            labelNote = "Mesa / Para llevar",
            voiceExamples = listOf("dos menús, veinticuatro soles", "jugo especial, doce soles", "pollo entero, sesenta y cinco"),
            defaultTrackStock = false
        ),
        BusinessRubric(
            id = "health_vet",
            category = "Salud y veterinaria",
            subCategories = listOf("Veterinaria", "Botica / Farmacia", "Consultorio / Tópico", "Óptica"),
            accentHex = "#0F766E",
            softHex = "#ECFDFB",
            labelCatalog = "Servicios",
            labelCatalogSingular = "Atención",
            labelStaff = "Veterinario / Dr.",
            labelNote = "Mascota / Paciente",
            voiceExamples = listOf("vacuna, cincuenta soles", "baño y corte, cuarenta soles", "paracetamol caja, ocho soles"),
            defaultTrackStock = false
        ),
        BusinessRubric(
            id = "beauty",
            category = "Peluquería y belleza",
            subCategories = listOf("Peluquería / Salón", "Barbería", "Uñas / Spa", "Cosméticos / Perfumería"),
            accentHex = "#7E2257",
            softHex = "#FBF0F6",
            labelCatalog = "Servicios",
            labelCatalogSingular = "Servicio",
            labelStaff = "Barbero / Estilista",
            labelNote = "Cliente / Detalle",
            voiceExamples = listOf("corte clásico, veinticinco soles", "tinte y cepillado, noventa soles", "manicure gel, treinta y cinco"),
            defaultTrackStock = false
        ),
        BusinessRubric(
            id = "home_hardware",
            category = "Hogar, librería y bazar",
            subCategories = listOf("Ferretería", "Librería / Bazar", "Artículos de limpieza", "Tienda de mascotas"),
            accentHex = "#B45309",
            softHex = "#FEF6EB",
            labelCatalog = "Artículos",
            labelCatalogSingular = "Artículo",
            labelStaff = "Despachador",
            labelNote = "Medida / Referencia",
            voiceExamples = listOf("kilo de clavos, nueve soles", "cuaderno triple raya, seis soles", "galón de pintura, cincuenta y cinco"),
            defaultTrackStock = true
        ),
        BusinessRubric(
            id = "tech",
            category = "Tecnología y reparación",
            subCategories = listOf("Celulares y accesorios", "Servicio técnico", "Cómputo / Electrónica"),
            accentHex = "#2563EB",
            softHex = "#EFF5FF",
            labelCatalog = "Equipos",
            labelCatalogSingular = "Equipo",
            labelStaff = "Técnico",
            labelNote = "Modelo / Serie",
            voiceExamples = listOf("cambio de pantalla, ciento veinte", "mica de vidrio, quince soles", "cargador rápido, cuarenta soles"),
            defaultTrackStock = true
        ),
        BusinessRubric(
            id = "services",
            category = "Servicios y otros",
            subCategories = listOf("Lavandería", "Imprenta / Fotocopias", "Otro negocio"),
            accentHex = "#475569",
            softHex = "#F1F5F9",
            labelCatalog = "Servicios",
            labelCatalogSingular = "Servicio",
            labelStaff = "Encargado",
            labelNote = "Ticket / Cliente",
            voiceExamples = listOf("lavado por kilo, diez soles", "cincuenta copias, cinco soles", "planchado docena, dieciocho soles"),
            defaultTrackStock = false
        )
    )

    fun byId(id: String?): BusinessRubric =
        all.firstOrNull { it.id == id } ?: all.first()

    fun resolveForStore(rubricId: String?, category: String?): BusinessRubric {
        if (!rubricId.isNullOrBlank()) return byId(rubricId)
        val c = category?.lowercase().orEmpty()
        return when {
            c.contains("ropa") || c.contains("moda") || c.contains("calzado") -> byId("fashion")
            c.contains("comida") || c.contains("restauran") -> byId("restaurant")
            c.contains("vet") || c.contains("botica") || c.contains("salud") -> byId("health_vet")
            c.contains("peluquer") || c.contains("barber") || c.contains("bellez") -> byId("beauty")
            c.contains("ferreter") || c.contains("librer") || c.contains("hogar") -> byId("home_hardware")
            c.contains("tecnolog") || c.contains("celular") -> byId("tech")
            c.contains("lavander") || c.contains("servicio") -> byId("services")
            else -> all.first()
        }
    }

    fun softHexForAccent(accentHex: String?, fallback: String): String =
        colorPalette.firstOrNull { it.accentHex.equals(accentHex, ignoreCase = true) }?.softHex ?: fallback
}
