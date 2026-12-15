import { useId, useRef, useState, type DragEvent } from "react";
import { ImagePlus, Shuffle, Trash2 } from "lucide-react";
import { ProfileAvatar } from "@/components/ProfileAvatar";
import { AVATAR_TYPES, AvatarImageError, readAvatarImage, type AvatarImageErrorCode } from "@/lib/profileAvatar";
import { useT } from "@/preferences/context";

type Props = {
    name: string;
    color: string;
    image?: string;
    onImageChange: (image: string | undefined) => void;
    onOtherColor: () => void;
};

const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes("Files");

/**
 * The avatar of the new profile: an image dropped on the zone or chosen with the button; without
 * one, the first letter of the name on its color. Shows the result as it will appear.
 */
export function AvatarDropzone({ name, color, image, onImageChange, onOtherColor }: Props) {
    const t = useT();
    const id = useId();
    const input = useRef<HTMLInputElement>(null);
    const [dragging, setDragging] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<AvatarImageErrorCode | null>(null);
    const [status, setStatus] = useState("");

    const load = async (file: File | undefined) => {
        if (!file) return;
        setError(null);
        setStatus(t("profiles.create.photoLoading"));
        setLoading(true);
        try {
            onImageChange(await readAvatarImage(file));
            setStatus(t("profiles.create.photoAdded"));
        } catch (e) {
            setError(e instanceof AvatarImageError ? e.code : "invalid");
            setStatus("");
        } finally {
            setLoading(false);
        }
    };

    const onDragOver = (event: DragEvent<HTMLDivElement>) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        setDragging(true);
    };

    return (
        <div className="form-group" role="group" aria-labelledby={`${id}-label`}>
            <span id={`${id}-label`} className="form-label">
                {t("profiles.create.photo")} <span className="form-optional">({t("profiles.create.photoOptional")})</span>
            </span>

            <div
                className={`avatar-dropzone${dragging ? " is-dragging" : ""}${error ? " has-error" : ""}`}
                data-testid="avatar-dropzone"
                onDragEnter={onDragOver}
                onDragOver={onDragOver}
                onDragLeave={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
                }}
                onDrop={(event) => {
                    event.preventDefault();
                    setDragging(false);
                    void load(event.dataTransfer.files[0]);
                }}
            >
                <ProfileAvatar name={name} color={color} image={image} className="profile-avatar preview-avatar" />

                <div className="avatar-dropzone__body">
                    <p className="avatar-dropzone__title">
                        <ImagePlus aria-hidden="true" />
                        {t("profiles.create.photoDrop")}
                    </p>
                    <p className="avatar-dropzone__or">{t("profiles.create.photoOr")}</p>
                    <div className="avatar-dropzone__actions">
                        <button type="button" className="dk-btn" onClick={() => input.current?.click()} disabled={loading} aria-describedby={`${id}-hint`}>
                            {t("profiles.create.photoBrowse")}
                        </button>
                        {image ? (
                            <button
                                type="button"
                                className="dk-btn dk-btn--ghost"
                                onClick={() => {
                                    onImageChange(undefined);
                                    setStatus("");
                                }}
                            >
                                <Trash2 aria-hidden="true" />
                                {t("profiles.create.photoRemove")}
                            </button>
                        ) : (
                            <button type="button" className="dk-btn dk-btn--ghost" onClick={onOtherColor}>
                                <Shuffle aria-hidden="true" />
                                {t("profiles.create.otherColor")}
                            </button>
                        )}
                    </div>
                    <input
                        ref={input}
                        type="file"
                        accept={AVATAR_TYPES.join(",")}
                        className="dk-sr-only"
                        tabIndex={-1}
                        aria-hidden="true"
                        data-testid="avatar-file-input"
                        onChange={(event) => {
                            void load(event.target.files?.[0]);
                            // The same file can be chosen again after removing it.
                            event.target.value = "";
                        }}
                    />
                </div>
            </div>

            <p id={`${id}-hint`} className="form-hint">
                {t("profiles.create.photoHint")}
            </p>
            {error && (
                <p role="alert" className="form-error">
                    {t(`profiles.create.photoError.${error}`)}
                </p>
            )}
            <p role="status" className="dk-sr-only">
                {status}
            </p>
        </div>
    );
}
