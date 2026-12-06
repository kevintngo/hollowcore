export type Ability = 'roll' | 'arc' | 'flare' | 'od';

export const abilityArt = (a: Ability) => `${import.meta.env.BASE_URL}assets/ui/icons/${a}.webp`;

export const abilityIcon = (a: Ability) => {
  const src = abilityArt(a);
  return `<img src="${src}" alt="" draggable="false"><img class="lit" src="${src}" alt="" draggable="false">`;
};
