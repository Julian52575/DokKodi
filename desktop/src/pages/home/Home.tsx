import { useLocation } from "react-router-dom";
import MediaCenter from "../../MediaCenter";

export default function Home({ onChangeProfile }) {
    const location = useLocation();
    const profile = location.state?.profile;

    return (
        <>
            <div className="mx-auto flex max-w-4xl items-center justify-end gap-3 px-6 pt-4">
                {profile && (
                    <p>
                        Bonjour {profile.name} {profile.avatar}
                    </p>
                )}
                <button className="text-sm underline" onClick={onChangeProfile}>
                    Changer de profil
                </button>
            </div>
            <MediaCenter />
        </>
    );
}
