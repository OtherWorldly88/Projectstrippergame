// Painted characters from ProjectPhotoGames (client/public/art/char_<name>.webp).
export const CHARACTERS = ["beanie", "bear", "boss_gorilla", "bunny", "cat", "cozy_bunny", "dapper_monkey", "denim_cat", "diva_cat", "dragon", "fedora_gorilla", "fox", "frog", "gent_raccoon", "ghost", "glam_bunny", "glam_cat", "glam_fox", "glam_owl", "glam_pig", "glam_raccoon", "glam_witch", "gorilla", "harness_gorilla", "lace_bunny", "latex_wolf", "leather_fox", "leather_pig", "leather_raccoon", "masked_fox", "masked_pig", "masked_wolf", "monkey", "moss", "mushroom", "owl", "party_cat", "pig", "pink_pig", "punk", "raccoon", "red_fox", "sheep", "sloth", "suit_man", "sunny_bunny", "traveller", "tux", "witch"] as const;

export function characterLabel(name: string) {
  return name.replace(/_/g, " ");
}
