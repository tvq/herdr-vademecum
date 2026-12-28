// What the panel says, in the language of this computer.
const en = {
  loading: "Reading the spec…", none: "This project has no vademecum spec yet.",
  noneMore: "A spec stands in a vademecum/ folder at the root of the project. Once it is there, this panel fills in.",
  trust: "This project has a vademecum spec.",
  trustMore: "Spec files are Ruby and may run code when they are read, now and after every change. Agree only in a project you trust.",
  read: "I trust it, read the spec", tool: "vademecum cannot run here.",
  toolMore: "Neither a vademecum command nor the Claude Code plugin was found.", broken: "The spec does not load.",
  failed: "The project could not be read.", unrefreshed: "Could not refresh, this is what was read before.",
  map: "Map", mapMore: "Click a box to see what it is.", scenarios: "Scenarios", journeys: "Journeys", states: "States",
  who: "Who may", waits: "Waiting", if: "if", nothing: "The spec says nothing here yet.",
  back: "Back", close: "Close", refresh: "Refresh", noPicture: "This drawing could not be made.",
};
const pl = {
  loading: "Czytam specyfikację…", none: "Ten projekt nie ma jeszcze specyfikacji vademecum.",
  noneMore: "Specyfikacja leży w folderze vademecum/ w katalogu głównym projektu. Gdy się pojawi, panel sam się wypełni.",
  trust: "Ten projekt ma specyfikację vademecum.",
  trustMore: "Pliki specyfikacji to Ruby i mogą wykonać kod przy wczytaniu, teraz i po każdej zmianie. Zgódź się tylko w projekcie, któremu ufasz.",
  read: "Ufam, wczytaj specyfikację", tool: "Nie da się tu uruchomić vademecum.",
  toolMore: "Nie znalazłem ani polecenia vademecum, ani wtyczki do Claude Code.", broken: "Specyfikacja się nie wczytuje.",
  failed: "Nie udało się odczytać projektu.", unrefreshed: "Nie udało się odświeżyć, to jest poprzedni odczyt.",
  map: "Mapa", mapMore: "Kliknij element, żeby zobaczyć, czym jest.", scenarios: "Scenariusze", journeys: "Podróże", states: "Stany",
  who: "Kto może", waits: "Czeka", if: "warunkowo", nothing: "Specyfikacja nic tu jeszcze nie mówi.",
  back: "Wróć", close: "Zamknij", refresh: "Odśwież", noPicture: "Nie udało się narysować tego diagramu.",
};
export const texts = language => language.startsWith("pl") ? pl : en;
