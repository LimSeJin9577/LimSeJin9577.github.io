import raw from '../data/profile.yaml?raw';
import { parseProfile } from './profile-schema';

export type { Profile } from './profile-schema';

export const profile = parseProfile(raw);
