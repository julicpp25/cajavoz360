import type { StoreDoc } from '../types/pos';

export interface RubricThemeColor {
  id: string;
  label: string;
  accent: string;
  soft: string;
}

export const RUBRIC_COLOR_PALETTE: RubricThemeColor[] = [
  { id: 'emerald', label: 'Esmeralda', accent: '#0E7C5B', soft: '#ECF7F3' },
  { id: 'indigo', label: 'Azul boutique', accent: '#1D4E89', soft: '#EEF4FB' },
  { id: 'terracotta', label: 'Terracota', accent: '#C2410C', soft: '#FFF1EB' },
  { id: 'teal', label: 'Turquesa', accent: '#0F766E', soft: '#ECFDFB' },
  { id: 'plum', label: 'Borgoña', accent: '#7E2257', soft: '#FBF0F6' },
  { id: 'amber', label: 'Ámbar', accent: '#B45309', soft: '#FEF6EB' },
  { id: 'blue', label: 'Azul digital', accent: '#2563EB', soft: '#EFF5FF' },
  { id: 'slate', label: 'Pizarra', accent: '#475569', soft: '#F1F5F9' },
];

export interface BusinessRubric {
  id: string;
  category: string;
  subCategories: string[];
  accentHex: string;
  softHex: string;
  labelCatalog: string; // ej. Productos, Prendas, Servicios, Carta
  labelCatalogSingular: string;
  labelStaff: string; // ej. Cajero, Vendedor, Barbero, Veterinario
  labelNote: string; // ej. Unidad / marca, Talla / color, Mascota
  voiceExamples: [string, string, string];
  defaultTrackStock: boolean;
}

export const BUSINESS_RUBRICS: BusinessRubric[] = [
  {
    id: 'food_retail',
    category: 'Alimentos y bebidas',
    subCategories: [
      'Bodega / Minimarket',
      'Frutería / Verdulería',
      'Panadería',
      'Carnicería / Avícola',
      'Licorería',
    ],
    accentHex: '#0E7C5B',
    softHex: '#ECF7F3',
    labelCatalog: 'Productos',
    labelCatalogSingular: 'Producto',
    labelStaff: 'Cajero',
    labelNote: 'Presentación / Marca',
    voiceExamples: [
      'gaseosa tres litros, doce cincuenta',
      'arroz cinco kilos, veintidós soles',
      'pan y leche, nueve soles',
    ],
    defaultTrackStock: true,
  },
  {
    id: 'fashion',
    category: 'Moda y calzado',
    subCategories: [
      'Tienda de ropa',
      'Ropa deportiva',
      'Calzado / Zapatillas',
      'Accesorios / Bisutería',
      'Ropa interior',
    ],
    accentHex: '#1D4E89',
    softHex: '#EEF4FB',
    labelCatalog: 'Prendas',
    labelCatalogSingular: 'Prenda',
    labelStaff: 'Vendedor',
    labelNote: 'Talla / Color',
    voiceExamples: [
      'buzo negro, ochenta soles',
      'dos polos, sesenta soles',
      'zapatilla urbana, ciento cuarenta',
    ],
    defaultTrackStock: true,
  },
  {
    id: 'restaurant',
    category: 'Comida y bebidas listas',
    subCategories: [
      'Restaurante / Menú',
      'Juguería / Sanguchería',
      'Pollería / Chifa',
      'Postres / Cafetería',
    ],
    accentHex: '#C2410C',
    softHex: '#FFF1EB',
    labelCatalog: 'Carta',
    labelCatalogSingular: 'Plato',
    labelStaff: 'Mozo',
    labelNote: 'Mesa / Para llevar',
    voiceExamples: [
      'dos menús, veinticuatro soles',
      'jugo especial, doce soles',
      'pollo entero, sesenta y cinco',
    ],
    defaultTrackStock: false,
  },
  {
    id: 'health_vet',
    category: 'Salud y veterinaria',
    subCategories: [
      'Veterinaria',
      'Botica / Farmacia',
      'Consultorio / Tópico',
      'Óptica',
    ],
    accentHex: '#0F766E',
    softHex: '#ECFDFB',
    labelCatalog: 'Servicios y prod.',
    labelCatalogSingular: 'Atención / Prod.',
    labelStaff: 'Veterinario / Dr.',
    labelNote: 'Mascota / Paciente',
    voiceExamples: [
      'vacuna, cincuenta soles',
      'baño y corte, cuarenta soles',
      'paracetamol caja, ocho soles',
    ],
    defaultTrackStock: false,
  },
  {
    id: 'beauty',
    category: 'Peluquería y belleza',
    subCategories: [
      'Peluquería / Salón',
      'Barbería',
      'Uñas / Spa',
      'Cosméticos / Perfumería',
    ],
    accentHex: '#7E2257',
    softHex: '#FBF0F6',
    labelCatalog: 'Servicios',
    labelCatalogSingular: 'Servicio',
    labelStaff: 'Barbero / Estilista',
    labelNote: 'Cliente / Detalle',
    voiceExamples: [
      'corte clásico, veinticinco soles',
      'tinte y cepillado, noventa soles',
      'manicure gel, treinta y cinco',
    ],
    defaultTrackStock: false,
  },
  {
    id: 'home_hardware',
    category: 'Hogar, librería y bazar',
    subCategories: [
      'Ferretería',
      'Librería / Bazar',
      'Artículos de limpieza',
      'Tienda de mascotas',
    ],
    accentHex: '#B45309',
    softHex: '#FEF6EB',
    labelCatalog: 'Artículos',
    labelCatalogSingular: 'Artículo',
    labelStaff: 'Despachador',
    labelNote: 'Medida / Referencia',
    voiceExamples: [
      'kilo de clavos, nueve soles',
      'cuaderno triple raya, seis soles',
      'galón de pintura, cincuenta y cinco',
    ],
    defaultTrackStock: true,
  },
  {
    id: 'tech',
    category: 'Tecnología y reparación',
    subCategories: [
      'Celulares y accesorios',
      'Servicio técnico',
      'Cómputo / Electrónica',
    ],
    accentHex: '#2563EB',
    softHex: '#EFF5FF',
    labelCatalog: 'Equipos y serv.',
    labelCatalogSingular: 'Equipo / Serv.',
    labelStaff: 'Técnico',
    labelNote: 'Modelo / Serie',
    voiceExamples: [
      'cambio de pantalla, ciento veinte',
      'mica de vidrio, quince soles',
      'cargador rápido, cuarenta soles',
    ],
    defaultTrackStock: true,
  },
  {
    id: 'services',
    category: 'Servicios y otros',
    subCategories: [
      'Lavandería',
      'Imprenta / Fotocopias',
      'Otro negocio',
    ],
    accentHex: '#475569',
    softHex: '#F1F5F9',
    labelCatalog: 'Servicios',
    labelCatalogSingular: 'Servicio',
    labelStaff: 'Encargado',
    labelNote: 'Ticket / Cliente',
    voiceExamples: [
      'lavado por kilo, diez soles',
      'cincuenta copias, cinco soles',
      'planchado docena, dieciocho soles',
    ],
    defaultTrackStock: false,
  },
];

export function getRubricById(rubricId?: string | null): BusinessRubric {
  if (!rubricId) return BUSINESS_RUBRICS[0];
  return BUSINESS_RUBRICS.find((r) => r.id === rubricId) ?? BUSINESS_RUBRICS[0];
}

export function inferRubricFromCategory(category?: string | null): BusinessRubric {
  if (!category) return BUSINESS_RUBRICS[0];
  const lower = category.toLowerCase();
  if (lower.includes('ropa') || lower.includes('moda') || lower.includes('calzado')) {
    return BUSINESS_RUBRICS.find((r) => r.id === 'fashion')!;
  }
  if (lower.includes('comida') || lower.includes('restauran') || lower.includes('juguer') || lower.includes('poller')) {
    return BUSINESS_RUBRICS.find((r) => r.id === 'restaurant')!;
  }
  if (lower.includes('vet') || lower.includes('botica') || lower.includes('farmac') || lower.includes('salud')) {
    return BUSINESS_RUBRICS.find((r) => r.id === 'health_vet')!;
  }
  if (lower.includes('peluquer') || lower.includes('barber') || lower.includes('bellez') || lower.includes('salón')) {
    return BUSINESS_RUBRICS.find((r) => r.id === 'beauty')!;
  }
  if (lower.includes('ferreter') || lower.includes('librer') || lower.includes('bazar') || lower.includes('hogar')) {
    return BUSINESS_RUBRICS.find((r) => r.id === 'home_hardware')!;
  }
  if (lower.includes('tecnolog') || lower.includes('celular') || lower.includes('cómputo')) {
    return BUSINESS_RUBRICS.find((r) => r.id === 'tech')!;
  }
  if (lower.includes('lavander') || lower.includes('imprent') || lower.includes('servicio') || lower.includes('otro')) {
    return BUSINESS_RUBRICS.find((r) => r.id === 'services')!;
  }
  return BUSINESS_RUBRICS[0];
}

export interface ResolvedStoreTheme {
  rubric: BusinessRubric;
  accent: string;
  soft: string;
}

export function resolveStoreTheme(store?: StoreDoc | null): ResolvedStoreTheme {
  const rubric = store?.rubricId
    ? getRubricById(store.rubricId)
    : inferRubricFromCategory(store?.category);

  const customPalette = store?.accentColor
    ? RUBRIC_COLOR_PALETTE.find(
        (c) => c.accent.toLowerCase() === store.accentColor?.toLowerCase()
      )
    : null;

  return {
    rubric,
    accent: customPalette?.accent ?? store?.accentColor ?? rubric.accentHex,
    soft: customPalette?.soft ?? rubric.softHex,
  };
}
