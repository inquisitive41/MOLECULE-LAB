/**
 * IUPAC 2021 standard atomic weights, CPK visualization colors, covalent/VdW radii,
 * typical valences, Pauling electronegativities, and atomic polarizabilities.
 */

export interface ElementData {
  symbol: string;
  atomicNumber: number;
  nameEn: string;
  nameRu: string;
  atomicWeight: number;
  exactMass: number;
  cpkHex: string;
  covalentRadius: number; // Å
  vdwRadius: number; // Å
  standardValences: number[];
  electronegativity: number;
  polarizability: number; // Å³
  crippenLogPDefault: number;
  mrDefault: number; // cm³/mol
}

export const ELEMENTS: Record<string, ElementData> = {
  H: {
    symbol: 'H', atomicNumber: 1, nameEn: 'Hydrogen', nameRu: 'Водород',
    atomicWeight: 1.008, exactMass: 1.007825, cpkHex: '#E5E7EB',
    covalentRadius: 0.31, vdwRadius: 1.20, standardValences: [1],
    electronegativity: 2.20, polarizability: 0.667, crippenLogPDefault: 0.123, mrDefault: 1.057,
  },
  B: {
    symbol: 'B', atomicNumber: 5, nameEn: 'Boron', nameRu: 'Бор',
    atomicWeight: 10.81, exactMass: 11.009305, cpkHex: '#F59E9E',
    covalentRadius: 0.84, vdwRadius: 1.92, standardValences: [3],
    electronegativity: 2.04, polarizability: 3.03, crippenLogPDefault: -0.35, mrDefault: 2.2,
  },
  C: {
    symbol: 'C', atomicNumber: 6, nameEn: 'Carbon', nameRu: 'Углерод',
    atomicWeight: 12.011, exactMass: 12.000000, cpkHex: '#64748B',
    covalentRadius: 0.76, vdwRadius: 1.70, standardValences: [4],
    electronegativity: 2.55, polarizability: 1.76, crippenLogPDefault: 0.144, mrDefault: 2.503,
  },
  N: {
    symbol: 'N', atomicNumber: 7, nameEn: 'Nitrogen', nameRu: 'Азот',
    atomicWeight: 14.007, exactMass: 14.003074, cpkHex: '#3B82F6',
    covalentRadius: 0.71, vdwRadius: 1.55, standardValences: [3, 4],
    electronegativity: 3.04, polarizability: 1.10, crippenLogPDefault: -0.70, mrDefault: 2.20,
  },
  O: {
    symbol: 'O', atomicNumber: 8, nameEn: 'Oxygen', nameRu: 'Кислород',
    atomicWeight: 15.999, exactMass: 15.994915, cpkHex: '#EF4444',
    covalentRadius: 0.66, vdwRadius: 1.52, standardValences: [2],
    electronegativity: 3.44, polarizability: 0.802, crippenLogPDefault: -0.42, mrDefault: 1.60,
  },
  F: {
    symbol: 'F', atomicNumber: 9, nameEn: 'Fluorine', nameRu: 'Фтор',
    atomicWeight: 18.9984, exactMass: 18.998403, cpkHex: '#22C55E',
    covalentRadius: 0.57, vdwRadius: 1.47, standardValences: [1],
    electronegativity: 3.98, polarizability: 0.557, crippenLogPDefault: 0.412, mrDefault: 1.108,
  },
  Si: {
    symbol: 'Si', atomicNumber: 14, nameEn: 'Silicon', nameRu: 'Кремний',
    atomicWeight: 28.085, exactMass: 27.976927, cpkHex: '#D97706',
    covalentRadius: 1.11, vdwRadius: 2.10, standardValences: [4],
    electronegativity: 1.90, polarizability: 5.38, crippenLogPDefault: 0.68, mrDefault: 7.38,
  },
  P: {
    symbol: 'P', atomicNumber: 15, nameEn: 'Phosphorus', nameRu: 'Фосфор',
    atomicWeight: 30.9738, exactMass: 30.973762, cpkHex: '#F97316',
    covalentRadius: 1.07, vdwRadius: 1.80, standardValences: [3, 5],
    electronegativity: 2.19, polarizability: 3.63, crippenLogPDefault: 0.36, mrDefault: 6.92,
  },
  S: {
    symbol: 'S', atomicNumber: 16, nameEn: 'Sulfur', nameRu: 'Сера',
    atomicWeight: 32.06, exactMass: 31.972071, cpkHex: '#EAB308',
    covalentRadius: 1.05, vdwRadius: 1.80, standardValences: [2, 4, 6],
    electronegativity: 2.58, polarizability: 2.90, crippenLogPDefault: 0.648, mrDefault: 7.59,
  },
  Cl: {
    symbol: 'Cl', atomicNumber: 17, nameEn: 'Chlorine', nameRu: 'Хлор',
    atomicWeight: 35.45, exactMass: 34.968853, cpkHex: '#10B981',
    covalentRadius: 1.02, vdwRadius: 1.75, standardValences: [1],
    electronegativity: 3.16, polarizability: 2.18, crippenLogPDefault: 0.689, mrDefault: 5.853,
  },
  Br: {
    symbol: 'Br', atomicNumber: 35, nameEn: 'Bromine', nameRu: 'Бром',
    atomicWeight: 79.904, exactMass: 78.918338, cpkHex: '#B91C1C',
    covalentRadius: 1.20, vdwRadius: 1.85, standardValences: [1],
    electronegativity: 2.96, polarizability: 3.05, crippenLogPDefault: 0.881, mrDefault: 8.927,
  },
  I: {
    symbol: 'I', atomicNumber: 53, nameEn: 'Iodine', nameRu: 'Йод',
    atomicWeight: 126.9045, exactMass: 126.904472, cpkHex: '#9333EA',
    covalentRadius: 1.39, vdwRadius: 1.98, standardValences: [1],
    electronegativity: 2.66, polarizability: 5.35, crippenLogPDefault: 1.12, mrDefault: 13.94,
  },
};

export const EDITOR_ELEMENTS = ['C', 'N', 'O', 'S', 'P', 'F', 'Cl', 'Br', 'I', 'Si', 'B', 'H'];

export function getElement(symbol: string): ElementData {
  const normalized = symbol.charAt(0).toUpperCase() + symbol.slice(1).toLowerCase();
  return ELEMENTS[normalized] ?? {
    symbol: normalized,
    atomicNumber: 6,
    nameEn: normalized,
    nameRu: normalized,
    atomicWeight: 12.011,
    exactMass: 12.0,
    cpkHex: '#94A3B8',
    covalentRadius: 0.80,
    vdwRadius: 1.70,
    standardValences: [4],
    electronegativity: 2.2,
    polarizability: 1.5,
    crippenLogPDefault: 0.0,
    mrDefault: 2.5,
  };
}
