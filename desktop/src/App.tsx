import AppRouter from "./router/AppRouter";
import { PreferencesProvider } from "./preferences/PreferencesProvider";
import "./styles/dokkodi.css";

export default function App() {
    return (
        <PreferencesProvider>
            <AppRouter />
        </PreferencesProvider>
    );
}
