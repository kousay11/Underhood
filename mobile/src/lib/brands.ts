// Car brands of the manuals catalog (backend /api/catalog/makes) and their logos (assets/brands, transparent PNGs from
// the open car-logos-dataset, trimmed to 256 px). Logos are trademarks of their owners, used to identify the brand.
import type { ImageSourcePropType } from 'react-native';

const LOGOS: Record<string, ImageSourcePropType> = {
  audi: require('../../assets/brands/audi.png'),
  bmw: require('../../assets/brands/bmw.png'),
  byd: require('../../assets/brands/byd.png'),
  chery: require('../../assets/brands/chery.png'),
  citroen: require('../../assets/brands/citroen.png'),
  dacia: require('../../assets/brands/dacia.png'),
  ds: require('../../assets/brands/ds.png'),
  fiat: require('../../assets/brands/fiat.png'),
  ford: require('../../assets/brands/ford.png'),
  hyundai: require('../../assets/brands/hyundai.png'),
  isuzu: require('../../assets/brands/isuzu.png'),
  kia: require('../../assets/brands/kia.png'),
  mahindra: require('../../assets/brands/mahindra.png'),
  'mercedes-benz': require('../../assets/brands/mercedes-benz.png'),
  mg: require('../../assets/brands/mg.png'),
  mitsubishi: require('../../assets/brands/mitsubishi.png'),
  nissan: require('../../assets/brands/nissan.png'),
  omoda: require('../../assets/brands/omoda.png'),
  opel: require('../../assets/brands/opel.png'),
  peugeot: require('../../assets/brands/peugeot.png'),
  renault: require('../../assets/brands/renault.png'),
  seat: require('../../assets/brands/seat.png'),
  skoda: require('../../assets/brands/skoda.png'),
  suzuki: require('../../assets/brands/suzuki.png'),
  toyota: require('../../assets/brands/toyota.png'),
  volkswagen: require('../../assets/brands/volkswagen.png'),
};

/** The catalog's brands, used when the backend cannot be reached (same names as /api/catalog/makes). */
export const BRANDS: string[] = [
  'Audi', 'BMW', 'BYD', 'Chery', 'Citroën', 'DS', 'Dacia', 'Fiat', 'Ford', 'Hyundai', 'Isuzu', 'Kia', 'MG', 'Mahindra',
  'Mercedes-Benz', 'Mitsubishi', 'Nissan', 'Omoda', 'Opel', 'Peugeot', 'Renault', 'Seat', 'Skoda', 'Suzuki', 'Toyota',
  'Volkswagen',
];

const ALIASES: Record<string, string> = { mercedes: 'mercedes-benz', benz: 'mercedes-benz', vw: 'volkswagen', 'ds-automobiles': 'ds' };

export function fold(s: string) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

export function brandKey(name?: string | null) {
  if (!name) return '';
  const k = fold(name).replace(/\s+/g, '-');
  return ALIASES[k] ?? k;
}

export function brandLogo(name?: string | null): ImageSourcePropType | undefined {
  return LOGOS[brandKey(name)];
}

/** The brand at the start of a free-text vehicle label ("Peugeot 208 2019" -> "Peugeot"). */
export function brandOf(label?: string | null): string | undefined {
  if (!label) return undefined;
  const f = fold(label);
  return [...BRANDS].sort((a, b) => b.length - a.length).find((b) => f.startsWith(fold(b)))
    ?? Object.keys(ALIASES).find((a) => f.startsWith(a));
}
