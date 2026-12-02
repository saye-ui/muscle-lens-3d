import { Header } from './components/Header/Header';
import { Viewport3D } from './components/Viewport3D/Viewport3D';
import { InfoPanel } from './components/InfoPanel/InfoPanel';

export function App() {
  return (
    <div className="h-screen w-screen flex flex-col bg-[#070b14] text-slate-100 overflow-hidden">
      <Header />
      <main className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        <Viewport3D />
        <InfoPanel />
      </main>
    </div>
  );
}

export default App;
