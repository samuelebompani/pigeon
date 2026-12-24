import type { unlocksAtLevel } from '@pigeon/shared';
import type { Translate } from '../i18n';

/** "Cappello da festa", "Mare"...: words for things that unlock with a level. */
export function unlockNames(things: ReturnType<typeof unlocksAtLevel>, t: Translate): string {
  return [
    ...things.accessories.map((id) => t(`pip.acc.${id}`)),
    ...things.colors.map((id) => t('nest.unlockColor', { color: t(`pip.color.${id}` as 'pip.color.rosa') })),
    ...things.foods.map((id) => t(`pip.food.${id}` as 'pip.food.pizza')),
    ...things.sceneries.map((id) => t(`nest.scenery.${id}` as 'nest.scenery.park')),
  ].join(', ');
}
