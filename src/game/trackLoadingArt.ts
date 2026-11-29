import { getTrackDefinition } from './tracks.ts';
import type { TrackBiome } from './types.ts';

export type TrackArtVariant = 'photo' | 'sahara' | 'alpine' | 'rainforest' | 'harbor';

export interface TrackLoadingArtSpec {
  trackId: string;
  variant: TrackArtVariant;
  imageUrl?: string;
  weatherLabel: string;
  surfaceTempC: number;
  tagline: string;
  strategyTip: string;
  fallbackGradient: string;
}

export const TRACK_LOADING_ART: Record<string, TrackLoadingArtSpec> = {
  'monza-strada': {
    trackId: 'monza-strada',
    variant: 'photo',
    imageUrl: '/src/assets/images/loading_monza_strada_1795890498583.jpg',
    weatherLabel: 'Crimson Dusk · Dry Tarmac',
    surfaceTempC: 34,
    tagline: 'Blistering slipstream straights and golden-hour parabolic sweepers.',
    strategyTip: 'Save ERS deployment for the main straight exit and carry speed wide through the final curve.',
    fallbackGradient: 'linear-gradient(135deg, #1A0B0B 0%, #7C2D12 52%, #EA580C 100%)',
  },
  'kyoto-midnight': {
    trackId: 'kyoto-midnight',
    variant: 'photo',
    imageUrl: '/src/assets/images/loading_kyoto_midnight_1795890500023.jpg',
    weatherLabel: 'Midnight Haze · Damp Expressway',
    surfaceTempC: 21,
    tagline: 'Sodium-lit expressway hairpins carved above the sleeping skyline.',
    strategyTip: 'Feather the brake early into the elevated S-bends to keep rear traction hooked up on exit.',
    fallbackGradient: 'linear-gradient(135deg, #0D090B 0%, #431407 58%, #C2410C 100%)',
  },
  'red-rock-canyon': {
    trackId: 'red-rock-canyon',
    variant: 'photo',
    imageUrl: '/src/assets/images/loading_red_rock_1795890500485.jpg',
    weatherLabel: 'Scorching Sunset · Dusty Shoulders',
    surfaceTempC: 46,
    tagline: 'High-elevation sandstone switchbacks blazing beneath desert fire.',
    strategyTip: 'Stay inside the clean racing line—straying onto dusty canyon shoulders scrubs vital momentum.',
    fallbackGradient: 'linear-gradient(135deg, #270D09 0%, #9A3412 50%, #F59E0B 100%)',
  },
  'nordic-glacier': {
    trackId: 'nordic-glacier',
    variant: 'photo',
    imageUrl: '/src/assets/images/loading_nordic_glacier_1795890501693.jpg',
    weatherLabel: 'Alpenglow Twilight · Cold Frost',
    surfaceTempC: 4,
    tagline: 'Sub-zero alpine ridges ignited by crimson twilight and amber floodlights.',
    strategyTip: 'Grip drops sharply to 86%—initiate controlled drifts with Space to rotate early and recharge boost.',
    fallbackGradient: 'linear-gradient(135deg, #120B10 0%, #7F1D1D 52%, #F97316 100%)',
  },
  'azure-coast': {
    trackId: 'azure-coast',
    variant: 'photo',
    imageUrl: '/src/assets/images/loading_azure_coast_1795890502903.jpg',
    weatherLabel: 'Harbor Sunset · High-Grip Street',
    surfaceTempC: 31,
    tagline: 'Razor-thin Mediterranean harbor barriers framed by fiery twilight.',
    strategyTip: 'Commit to late-apex braking through the tight harbor chicanes—narrow walls punish wide exits.',
    fallbackGradient: 'linear-gradient(135deg, #170A0D 0%, #991B1B 48%, #F59E0B 100%)',
  },
  'sahara-dunes': {
    trackId: 'sahara-dunes',
    variant: 'sahara',
    weatherLabel: 'Ember Sandstorm · Warm Oasis',
    surfaceTempC: 49,
    tagline: 'Sweeping desert ridges and golden dune crests built for high-angle slides.',
    strategyTip: 'Use the 22m wide track to link long powerslides and charge your boost meter before the back straight.',
    fallbackGradient: 'linear-gradient(135deg, #1F0D07 0%, #9A3412 50%, #F59E0B 100%)',
  },
  'alpenring-gp': {
    trackId: 'alpenring-gp',
    variant: 'alpine',
    weatherLabel: 'Golden Hour · Crisp Mountain Air',
    surfaceTempC: 24,
    tagline: 'Steep alpine climbs and blind downhill braking zones through pine valleys.',
    strategyTip: 'Brake in a straight line before the downhill compression crests to prevent front-axle lockup.',
    fallbackGradient: 'linear-gradient(135deg, #140B0C 0%, #7C2D12 52%, #FBBF24 100%)',
  },
  'emerald-rainforest': {
    trackId: 'emerald-rainforest',
    variant: 'rainforest',
    weatherLabel: 'Amber Monsoon Dusk · Humid Canopy',
    surfaceTempC: 33,
    tagline: 'Misty volcanic canopy turns threaded with fiery golden sunbeams.',
    strategyTip: 'Chain the infield double-apex bends smoothly—sacrificing entry speed unlocks a huge straightaway launch.',
    fallbackGradient: 'linear-gradient(135deg, #0F120D 0%, #6D2812 55%, #EA580C 100%)',
  },
  'harbor-foundry': {
    trackId: 'harbor-foundry',
    variant: 'harbor',
    weatherLabel: 'Forge Night · Floodlit Dockyard',
    surfaceTempC: 19,
    tagline: 'Industrial steel gantries and heavy-braking container dockyard hairpins.',
    strategyTip: 'High-braking setups dominate here—fire full boost immediately after straightening out of each 90-degree hairpin.',
    fallbackGradient: 'linear-gradient(135deg, #0D090A 0%, #450A0A 52%, #EA580C 100%)',
  },
  'apex-grand-prix': {
    trackId: 'apex-grand-prix',
    variant: 'photo',
    imageUrl: '/src/assets/images/loading_phoenix_gp_1795890503638.jpg',
    weatherLabel: 'Championship Night · Floodlit Arena',
    surfaceTempC: 29,
    tagline: 'The blazing cathedral of the Phoenix World Series under molten stadium lights.',
    strategyTip: 'Maximum 108% arena tarmac grip lets you carry full throttle through the stadium esses with DRS active.',
    fallbackGradient: 'linear-gradient(135deg, #12080A 0%, #991B1B 50%, #F59E0B 100%)',
  },
};

const BIOME_ART_TEMPLATE: Record<TrackBiome, Omit<TrackLoadingArtSpec, 'trackId' | 'tagline'>> = {
  parkland: {
    variant: 'photo',
    imageUrl: '/src/assets/images/loading_monza_strada_1795890498583.jpg',
    weatherLabel: 'Golden Hour · High-Grip Parkland',
    surfaceTempC: 31,
    strategyTip: 'Carry momentum through flowing sweepers and fire ERS exiting onto the long back straight.',
    fallbackGradient: 'linear-gradient(135deg, #1A0B0B 0%, #7C2D12 52%, #EA580C 100%)',
  },
  midnight_city: {
    variant: 'photo',
    imageUrl: '/src/assets/images/loading_kyoto_midnight_1795890500023.jpg',
    weatherLabel: 'Midnight Skyline · Neon Asphalt',
    surfaceTempC: 20,
    strategyTip: 'Brake early and square off tight city corners to launch cleanly without grazing barriers.',
    fallbackGradient: 'linear-gradient(135deg, #0D090B 0%, #431407 58%, #C2410C 100%)',
  },
  canyon: {
    variant: 'photo',
    imageUrl: '/src/assets/images/loading_red_rock_1795890500485.jpg',
    weatherLabel: 'Desert Sunset · Dusty Shoulders',
    surfaceTempC: 45,
    strategyTip: 'Stay glued to the clean tarmac groove—wide canyon shoulders quickly scrub exit speed.',
    fallbackGradient: 'linear-gradient(135deg, #270D09 0%, #9A3412 50%, #F59E0B 100%)',
  },
  glacier: {
    variant: 'photo',
    imageUrl: '/src/assets/images/loading_nordic_glacier_1795890501693.jpg',
    weatherLabel: 'Arctic Twilight · Cold Frost',
    surfaceTempC: 3,
    strategyTip: 'Cold surface grip rewards early turn-in and controlled Spacebar drifts to build boost.',
    fallbackGradient: 'linear-gradient(135deg, #120B10 0%, #7F1D1D 52%, #F97316 100%)',
  },
  coastal: {
    variant: 'photo',
    imageUrl: '/src/assets/images/loading_azure_coast_1795890502903.jpg',
    weatherLabel: 'Coastal Dusk · Sea Breeze Tarmac',
    surfaceTempC: 29,
    strategyTip: 'Commit to late-apex entries along narrow coastal barriers for maximum exit traction.',
    fallbackGradient: 'linear-gradient(135deg, #170A0D 0%, #991B1B 48%, #F59E0B 100%)',
  },
  desert: {
    variant: 'sahara',
    weatherLabel: 'Amber Heat · Desert Circuit',
    surfaceTempC: 48,
    strategyTip: 'Use the generous track width to link sweeping slides and manage tire temperatures over long stints.',
    fallbackGradient: 'linear-gradient(135deg, #1F0D07 0%, #9A3412 50%, #F59E0B 100%)',
  },
  alpine: {
    variant: 'alpine',
    weatherLabel: 'High Altitude · Crisp Alpine Air',
    surfaceTempC: 22,
    strategyTip: 'Brake straight before downhill compression zones and use high downforce through summit bends.',
    fallbackGradient: 'linear-gradient(135deg, #140B0C 0%, #7C2D12 52%, #FBBF24 100%)',
  },
  rainforest: {
    variant: 'rainforest',
    weatherLabel: 'Humid Canopy · Tropical Tarmac',
    surfaceTempC: 34,
    strategyTip: 'Smooth steering inputs preserve tire life through rapid double-apex tropical chicanes.',
    fallbackGradient: 'linear-gradient(135deg, #0F120D 0%, #6D2812 55%, #EA580C 100%)',
  },
  industrial: {
    variant: 'harbor',
    weatherLabel: 'Floodlit Dockyard · Heavy Braking',
    surfaceTempC: 19,
    strategyTip: 'Prioritize braking stability and fire boost immediately after straightening out of tight port hairpins.',
    fallbackGradient: 'linear-gradient(135deg, #0D090A 0%, #450A0A 52%, #EA580C 100%)',
  },
  stadium: {
    variant: 'photo',
    imageUrl: '/src/assets/images/loading_phoenix_gp_1795890503638.jpg',
    weatherLabel: 'Floodlit Arena · Peak Grip',
    surfaceTempC: 28,
    strategyTip: 'Exploit high arena grip to stay flat-out through the stadium esses with DRS active.',
    fallbackGradient: 'linear-gradient(135deg, #12080A 0%, #991B1B 50%, #F59E0B 100%)',
  },
};

export function getTrackLoadingArt(trackId: string): TrackLoadingArtSpec {
  if (TRACK_LOADING_ART[trackId]) {
    return TRACK_LOADING_ART[trackId];
  }
  const def = getTrackDefinition(trackId);
  const template = BIOME_ART_TEMPLATE[def.biome] ?? BIOME_ART_TEMPLATE.parkland;
  return {
    trackId: def.id,
    ...template,
    tagline: def.description,
  };
}
