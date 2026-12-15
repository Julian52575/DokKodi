export interface Profile {
    id: string;
    name: string;
    /** Background of the initial, when there is no image. */
    color: string;
    /** The picture the user dropped, as a small square data URL; without it the avatar is the name's initial. */
    image?: string;
    isChild: boolean;
}
