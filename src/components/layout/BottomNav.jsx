import { Home, MapPin, BarChart3, Route, Settings, Coffee, MessageCircle } from 'lucide-react';

export default function BottomNav({ activeTab, onTabChange, badges }) {
  // Tab labels in carrier language (Dana, Dec 24, 2026): the day-start
  // screen is Office, the stop list is Street, and they lead the bar in
  // the order a carrier works the day. The stats tab is labeled History
  // since 2026.12.101 (checklist item 102, Build 2): the screen is the
  // carrier's day list across routes plus the pay cards, and the
  // per-route numbers live behind the Stats button on each route card.
  // Internal tab ids are unchanged.
  const tabs = [
    { id: 'today', label: 'Office', icon: Home },
    { id: 'waypoints', label: 'Street', icon: MapPin },
    { id: 'routes', label: 'Routes', icon: Route },
    { id: 'timers', label: 'Breaks', icon: Coffee },
    { id: 'messages', label: 'Texts', icon: MessageCircle },
    { id: 'stats', label: 'History', icon: BarChart3 },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <nav className="fixed bottom-0 left-0 right-0 bg-black border-t border-gray-800 z-40">
      <div className="flex justify-around items-center h-16 max-w-2xl mx-auto">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          const badge = Math.max(0, Number(badges?.[tab.id]) || 0);

          return (
            <button
              key={tab.id}
              onClick={() => onTabChange(tab.id)}
              className={`flex flex-col items-center justify-center flex-1 h-full transition-colors ${
                isActive
                  ? 'text-blue-500'
                  : 'text-gray-400 hover:text-gray-300'
              }`}
            >
              <span className="relative">
                <Icon className={`w-6 h-6 mb-1 ${isActive ? 'stroke-2' : 'stroke-1.5'}`} />
                {badge > 0 && (
                  <span className="absolute -top-1.5 -right-3 min-w-5 h-5 px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center">
                    {badge}
                  </span>
                )}
              </span>
              <span className={`text-xs ${isActive ? 'font-semibold' : 'font-normal'}`}>
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}