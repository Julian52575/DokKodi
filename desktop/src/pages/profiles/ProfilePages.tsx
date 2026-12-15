import { useState, type FormEvent, type KeyboardEvent } from "react";
import { ProfileAvatar } from "@/components/ProfileAvatar";
import { randomAvatarColor } from "@/lib/profileAvatar";
import { useT } from "@/preferences/context";
import type { Profile } from "@/types/profile";
import { AvatarDropzone } from "./AvatarDropzone";
import "@/styles/dokkodi.css";
import "./ProfilePages.css";

const DEFAULT_PROFILES: Profile[] = [
    { id: "1", name: "Arthur", color: "#1D4ED8", isChild: false },
    { id: "2", name: "Antoine", color: "#6D28D9", isChild: false },
    { id: "3", name: "Rulian", color: "#047857", isChild: false },
];

type ProfilePagesProps = {
    initialProfiles?: Profile[];
    onSelectProfile?: (profile: Profile) => void;
    onCreateProfile?: (profile: Profile) => void;
};

export default function ProfilePages({
    initialProfiles = DEFAULT_PROFILES,
    onSelectProfile = () => {},
    onCreateProfile = () => {},
}: ProfilePagesProps) {
    const t = useT();
    const [profiles, setProfiles] = useState(initialProfiles);
    const [page, setPage] = useState<"select" | "create">("select");

    const [name, setName] = useState("");
    const [image, setImage] = useState<string | undefined>();
    const [color, setColor] = useState(() => randomAvatarColor());
    const [isChild, setIsChild] = useState(false);

    const resetForm = () => {
        setName("");
        setImage(undefined);
        setColor((previous) => randomAvatarColor(previous));
        setIsChild(false);
    };

    const openCreation = () => {
        resetForm();
        setPage("create");
    };

    const goBack = () => {
        setPage("select");
    };

    const handleCreate = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();

        const trimmedName = name.trim();

        if (!trimmedName) return;

        const newProfile: Profile = {
            id: String(Date.now()),
            name: trimmedName,
            color,
            ...(image ? { image } : {}),
            isChild,
        };

        setProfiles((previous) => [...previous, newProfile]);
        onCreateProfile(newProfile);

        resetForm();
        setPage("select");
    };

    const handleSelect = (profile: Profile) => {
        onSelectProfile(profile);
    };

    const handleProfileKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
        const directions = [
            "ArrowRight",
            "ArrowLeft",
            "ArrowDown",
            "ArrowUp",
        ];

        if (!directions.includes(event.key)) return;

        const container = event.currentTarget.parentElement;
        if (!container) return;
        const cards = Array.from(
            container.querySelectorAll<HTMLElement>("[data-profile]")
        );

        const currentIndex = cards.indexOf(event.currentTarget);

        const columns = Math.max(
            1,
            Math.floor(container.clientWidth / 190)
        );

        const offsets: Record<string, number> = {
            ArrowRight: 1,
            ArrowLeft: -1,
            ArrowDown: columns,
            ArrowUp: -columns,
        };

        const nextIndex = currentIndex + offsets[event.key];

        if (nextIndex >= 0 && nextIndex < cards.length) {
            event.preventDefault();
            cards[nextIndex].focus();
        }
    };

    return (
        <main className="profile-page">
            <header className="profile-header">
                <div className="profile-logo">
                    <span className="logo-symbol">D</span>
                    <span className="logo-name">Dok<span>Kodi</span></span>
                </div>
            </header>

            {page === "select" ? (
                <section className="profile-content">
                    <h1>{t("profiles.title")}</h1>
                    <p className="profile-subtitle">
                        {t("profiles.subtitle")}
                    </p>

                    <div className="profile-grid">
                        {profiles.map((profile) => (
                            <button
                                key={profile.id}
                                className="profile-card"
                                data-profile
                                onClick={() => handleSelect(profile)}
                                onKeyDown={handleProfileKeyDown}
                                aria-label={t(profile.isChild ? "profiles.selectChild" : "profiles.select", { name: profile.name })}
                            >
                                <ProfileAvatar
                                    name={profile.name}
                                    color={profile.color}
                                    image={profile.image}
                                    className="profile-avatar"
                                >
                                    {profile.isChild && (
                                        <span className="child-badge">
                                            {t("home.childBadge")}
                                        </span>
                                    )}
                                </ProfileAvatar>

                                <span className="profile-name">
                                    {profile.name}
                                </span>
                            </button>
                        ))}

                        <button
                            className="profile-card add-profile"
                            onClick={openCreation}
                            aria-label={t("profiles.add")}
                        >
                            <div className="add-avatar">
                                <span>+</span>
                            </div>
                            <span className="profile-name">
                                {t("profiles.add")}
                            </span>
                        </button>
                    </div>

                    <p className="profile-hint">
                        {t("profiles.hint")}
                    </p>
                </section>
            ) : (
                <section className="profile-content create-content">
                    <button
                        className="back-button"
                        onClick={goBack}
                    >
                        <span aria-hidden="true">←</span> {t("nav.back")}
                    </button>

                    <h1>{t("profiles.create.title")}</h1>
                    <p className="profile-subtitle">
                        {t("profiles.create.subtitle")}
                    </p>

                    <form
                        className="profile-form"
                        onSubmit={handleCreate}
                    >
                        <div className="form-group">
                            <label htmlFor="profile-name">
                                {t("profiles.create.name")}
                            </label>
                            <input
                                id="profile-name"
                                type="text"
                                value={name}
                                onChange={(event) =>
                                    setName(event.target.value)
                                }
                                placeholder={t("profiles.create.namePlaceholder")}
                                maxLength={24}
                                required
                                autoFocus
                            />
                        </div>

                        <AvatarDropzone
                            name={name}
                            color={color}
                            image={image}
                            onImageChange={setImage}
                            onOtherColor={() => setColor((previous) => randomAvatarColor(previous))}
                        />

                        <label className="child-option">
                            <input
                                type="checkbox"
                                checked={isChild}
                                onChange={(event) =>
                                    setIsChild(event.target.checked)
                                }
                            />
                            <span className="custom-checkbox" />
                            <span>
                                <strong>{t("profiles.create.child")}</strong>
                                <small>
                                    {t("profiles.create.childHint")}
                                </small>
                            </span>
                        </label>

                        <button
                            type="submit"
                            className="create-button"
                            disabled={!name.trim()}
                        >
                            {t("profiles.create.submit")}
                        </button>
                    </form>
                </section>
            )}
        </main>
    );
}
