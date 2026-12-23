import SwiftUI
struct Spot: Identifiable, Codable { var id = UUID(); var name: String; var time: String; var day: String; var stay: Int = 60; var fixed = false; var emoji: String? = nil; var displayEmoji: String { emoji ?? (name.contains("空港") ? "✈️" : name.contains("ホテル") ? "🏨" : "📍") } }
struct Expense: Identifiable, Codable { var id = UUID(); var name: String; var amount: Int }
struct Trip: Identifiable, Codable { var id = UUID(); var name: String; var start: String; var end: String; var spots: [Spot] = []; var expenses: [Expense] = []; var reservations: [String] = []; var members: [String] = [] }
struct ContentView: View {
 @AppStorage("diamondTrips") private var stored = Data()
 @State private var trips = [Trip(name: "Budapest 2027", start: "2027-05-27", end: "2027-05-31", spots: [Spot(name: "空港", time: "14:00", day: "2027-05-27", fixed: true), Spot(name: "ホテル", time: "15:30", day: "2027-05-27", fixed: true)])]
 @State private var selected = 0
 @State private var adding = false
 @State private var name = ""
 @State private var start = "2027-05-27"
 @State private var end = "2027-05-31"
 @State private var priority = "移動時間"
 @State private var proposed = false
 @AppStorage("mapProvider") private var provider = "自動"
 var body: some View { TabView {
 NavigationStack { List { ForEach(trips.indices, id: \.self) { i in NavigationLink { TripDetail(trip: $trips[i]) } label: { VStack(alignment: .leading) { Text(trips[i].name).font(.title2.bold()); Text("\(trips[i].start) — \(trips[i].end)").foregroundStyle(.secondary); Text("\(trips[i].spots.count) スポット").font(.caption) }.padding(.vertical, 12) }.simultaneousGesture(TapGesture().onEnded { selected = i }) } }.navigationTitle("My Trips").toolbar { Button { adding = true } label: { Image(systemName: "plus") } } }.tabItem { Label("旅行", systemImage: "suitcase") }
 NavigationStack { List { ForEach(trips.indices, id: \.self) { i in Section(trips[i].name) { ForEach(trips[i].spots) { s in Text("\(s.displayEmoji) \(s.name)") } } } }.navigationTitle("スポット") }.tabItem { Label("スポット", systemImage: "mappin") }
 NavigationStack { Form { Picker("対象旅行", selection: $selected) { ForEach(trips.indices, id: \.self) { Text(trips[$0].name).tag($0) } }; Picker("優先条件", selection: $priority) { ForEach(["移動時間", "交通費", "余裕", "訪問数", "徒歩", "乗換"], id: \.self) { Text($0) } }; Button("プランを提案（デモ）") { proposed = true }; if proposed { Text("実際のAI・経路検索は未接続です"); ForEach(trips[selected].spots) { Text("\($0.time) \($0.name)") }; Button("推奨滞在時間を適用") { for i in trips[selected].spots.indices where !trips[selected].spots[i].fixed { trips[selected].spots[i].stay = 60 } } } }.navigationTitle("AI Planner") }.tabItem { Label("AIプラン", systemImage: "sparkles") }
 NavigationStack { Form { Picker("地図", selection: $provider) { ForEach(["自動", "Google", "NAVER"], id: \.self) { Text($0) } }; Text("日本語・ローカル保存版"); Text("Firebase・課金未接続") }.navigationTitle("設定") }.tabItem { Label("設定", systemImage: "gearshape") }
 }.tint(.primary).onAppear { if let decoded = try? JSONDecoder().decode([Trip].self, from: stored), !decoded.isEmpty { trips = decoded } }.onChange(of: trips.map { (try? JSONEncoder().encode($0)) ?? Data() }) { _ in stored = (try? JSONEncoder().encode(trips)) ?? Data() }.sheet(isPresented: $adding) { NavigationStack { Form { TextField("旅行名", text: $name); TextField("開始日 YYYY-MM-DD", text: $start); TextField("終了日 YYYY-MM-DD", text: $end) }.navigationTitle("新規旅行").toolbar { Button("保存") { if !name.isEmpty { trips.append(Trip(name: name, start: start, end: end)); name = ""; adding = false } } } } } }
}
struct TripDetail: View {
 @Binding var trip: Trip
 @State private var emoji = "📍"; @State private var name = ""; @State private var day = "2027-05-27"; @State private var time = "09:00"; @State private var amount = ""; @State private var fixed = false; @State private var mode = "電車"; @State private var departure = "12:00"; @State private var showRoute = false; @State private var kind = "スポット"; @State private var adding = false
 var body: some View { List { Section("旅程") { ForEach($trip.spots) { $s in VStack(alignment: .leading, spacing: 8) { Text(s.day).font(.caption); TextField("名称", text: $s.name).font(.headline); EmojiPicker(value: Binding(get: { s.displayEmoji }, set: { s.emoji = $0 })); TextField("時刻", text: $s.time); Stepper("滞在 \(s.stay) 分", value: $s.stay, in: 5...600, step: 5); Toggle("固定", isOn: $s.fixed); Button("交通手段・時刻（仮）") { showRoute = true }; if let url = URL(string: "https://www.google.com/maps/search/?api=1&query=" + (s.name.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "")) { Link("地図で開く", destination: url) } } }.onMove { trip.spots.move(fromOffsets: $0, toOffset: $1) }.onDelete { trip.spots.remove(atOffsets: $0) }; Button("＋ スポット") { open("スポット") } }; Section("予約") { ForEach(trip.reservations, id: \.self) { Text($0) }; Button("＋ 航空券・ホテル") { open("予約") } }; Section("費用") { Text("合計 ¥\(trip.expenses.reduce(0) { $0 + $1.amount })"); ForEach(trip.expenses) { Text("\($0.name) ¥\($0.amount)") }; Button("＋ 費用") { open("費用") } }; Section("共同編集（デモ）") { ForEach(trip.members, id: \.self) { Text($0) }; Button("＋ メンバー") { open("メンバー") } } }.navigationTitle(trip.name).toolbar { EditButton() }.sheet(isPresented: $adding) { NavigationStack { Form { TextField("名称", text: $name); if kind == "スポット" { EmojiPicker(value: $emoji); TextField("日付", text: $day); TextField("時刻", text: $time); Toggle("固定", isOn: $fixed) }; if kind == "費用" { TextField("金額", text: $amount).keyboardType(.numberPad) } }.navigationTitle(kind).toolbar { Button("保存") { guard !name.isEmpty else { return }; switch kind { case "スポット": trip.spots.append(Spot(name: name, time: time, day: day, fixed: fixed, emoji: emoji)); case "費用": trip.expenses.append(Expense(name: name, amount: Int(amount) ?? 0)); case "予約": trip.reservations.append(name); default: trip.members.append(name) }; adding = false } } } }.sheet(isPresented: $showRoute) { NavigationStack { Form { TextField("出発時刻", text: $departure); Picker("交通手段", selection: $mode) { ForEach(["電車", "バス", "徒歩", "タクシー"], id: \.self) { Text($0) } }; Text("仮データ：実際の時刻表は未接続") }.navigationTitle("移動候補").toolbar { Button("閉じる") { showRoute = false } } } } }
 func open(_ k: String) { kind = k; name = ""; emoji = "📍"; day = trip.start; adding = true }
}

struct EmojiPicker: View {
 @Binding var value: String
 let choices = ["✈️","🏨","🚃","🚌","🚕","🍽️","☕","🛍️","🏰","📸","🎫","💎","📍"]
 var body: some View { VStack(alignment: .leading) { TextField("絵文字（自由入力）", text: $value); LazyVGrid(columns: [GridItem(.adaptive(minimum: 44))]) { ForEach(choices, id: \.self) { e in Button(e) { value = e }.buttonStyle(.borderless) }; Button("なし") { value = "" }.buttonStyle(.borderless) } } }
}
