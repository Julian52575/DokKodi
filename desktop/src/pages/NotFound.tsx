import { useNavigate } from "react-router-dom";
import { useT } from "@/preferences/context";
import "@/styles/dokkodi.css";
import "./profiles/ProfilePages.css";

export default function NotFound() {
    const navigate = useNavigate();
    const t = useT();

    return (
        <main className="profile-page">
            <section className="profile-content">
                <h1>404</h1>
                <p className="profile-subtitle">
                    {t("notFound.body")}
                </p>

                <button
                    className="create-button"
                    onClick={() => navigate("/profiles")}
                >
                    {t("notFound.back")}
                </button>
            </section>
        </main>
    );
}
