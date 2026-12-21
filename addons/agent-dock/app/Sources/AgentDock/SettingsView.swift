import SwiftUI

struct SettingsView: View {
    @EnvironmentObject var store: Store

    @State private var defaultRuntime: String = ""
    @State private var ticketMachine: String = ""
    @State private var terminalSetting: String = "auto"
    @State private var openSetting: String = "tab"
    @State private var runtimeEnabled: [String: Bool] = [:]
    @State private var runtimeModel: [String: String] = [:]
    @State private var runtimeProvider: [String: String] = [:]
    @State private var runtimeCommand: [String: String] = [:]
    @State private var agentRuntime: [String: String] = [:]
    @State private var agentModel: [String: String] = [:]
    @State private var agentFilter: String = ""
    @State private var saving: Bool = false
    @State private var statusText: String = ""
    @State private var loadedVault: String = ""

    private var enabledRuntimes: [Runtime] {
        (store.roster?.runtimes ?? []).filter { runtimeEnabled[$0.id] ?? $0.isEnabled }
    }

    private var filteredAgents: [Agent] {
        guard let agents = store.roster?.agents else { return [] }
        let q = agentFilter.trimmingCharacters(in: .whitespaces).lowercased()
        return agents.filter { a in
            q.isEmpty || [a.name, a.role, a.team_name].contains { $0.lowercased().contains(q) }
        }
    }

    var body: some View {
        if let roster = store.roster {
            VStack(spacing: 0) {
                ScrollView {
                    VStack(alignment: .leading, spacing: 24) {
                        headerSection(roster)
                        defaultsSection(roster)
                        harnessesSection(roster)
                        agentsSection(roster)
                    }
                    .padding(20)
                }
                Divider()
                HStack(spacing: 12) {
                    Text(statusText.isEmpty ? "Writes to \(roster.vault)/secondbrain.json (shared with Zovo Config)" : statusText)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                    Spacer()
                    Button("Reload") { syncFromRoster(roster); statusText = "Reloaded from vault." }
                        .disabled(saving)
                    Button(saving ? "Saving..." : "Save Settings") { save(roster) }
                        .buttonStyle(.borderedProminent)
                        .disabled(saving || enabledRuntimes.isEmpty)
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 12)
                .background(Color(nsColor: .windowBackgroundColor))
            }
            .onAppear {
                if loadedVault != roster.vault { syncFromRoster(roster) }
            }
            .onChange(of: roster.vault) { _ in syncFromRoster(roster) }
        } else {
            VStack(spacing: 12) {
                Text("No vault loaded").font(.title3)
                Text("Choose a vault to configure harnesses, default models, and environments.")
                    .foregroundStyle(.secondary)
                Button("Choose Vault...") { store.chooseVault() }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private func headerSection(_ roster: Roster) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Agent & Harness Settings").font(.title2.weight(.semibold))
            Text("Configure which harnesses appear in Agent Dock, the global default harness and environment, and default models globally or per agent. Changes sync directly with secondbrain.json.")
                .font(.callout)
                .foregroundStyle(.secondary)
        }
    }

    private func defaultsSection(_ roster: Roster) -> some View {
        GroupBox("Global Defaults") {
            Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 10) {
                GridRow {
                    Text("Default Harness").frame(width: 150, alignment: .trailing).foregroundStyle(.secondary)
                    Picker("", selection: $defaultRuntime) {
                        Text("Auto (agent roster / first installed)").tag("")
                        ForEach(enabledRuntimes) { rt in
                            Text("\(rt.label) (\(rt.id))").tag(rt.id)
                        }
                    }
                    .labelsHidden()
                    .frame(maxWidth: 320, alignment: .leading)
                }
                GridRow {
                    Text("Default Environment").frame(width: 150, alignment: .trailing).foregroundStyle(.secondary)
                    HStack(spacing: 8) {
                        TextField("e.g. m1max", text: $ticketMachine)
                            .textFieldStyle(.roundedBorder)
                            .frame(width: 180)
                        if let machines = roster.machines, !machines.isEmpty {
                            Menu("Pick machine") {
                                Button("None (unset)") { ticketMachine = "" }
                                Divider()
                                ForEach(machines, id: \.self) { m in
                                    Button(m) { ticketMachine = m }
                                }
                            }
                            .fixedSize()
                        }
                    }
                }
                GridRow {
                    Text("Terminal").frame(width: 150, alignment: .trailing).foregroundStyle(.secondary)
                    HStack(spacing: 12) {
                        Picker("", selection: $terminalSetting) {
                            Text("Auto").tag("auto")
                            Text("Ghostty").tag("ghostty")
                            Text("Terminal.app").tag("terminal")
                        }
                        .labelsHidden()
                        .frame(width: 140)
                        Picker("Open in", selection: $openSetting) {
                            Text("Tab").tag("tab")
                            Text("Window").tag("window")
                        }
                        .frame(width: 160)
                    }
                }
            }
            .padding(10)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func harnessesSection(_ roster: Roster) -> some View {
        GroupBox("Harnesses (toggle to show or hide in Agent Dock)") {
            VStack(spacing: 10) {
                ForEach(roster.runtimes) { rt in
                    let enabledBinding = Binding<Bool>(
                        get: { runtimeEnabled[rt.id] ?? rt.isEnabled },
                        set: { newVal in
                            runtimeEnabled[rt.id] = newVal
                            if !newVal && defaultRuntime == rt.id { defaultRuntime = "" }
                        }
                    )
                    let modelBinding = Binding<String>(
                        get: { runtimeModel[rt.id] ?? rt.model },
                        set: { runtimeModel[rt.id] = $0 }
                    )
                    let commandBinding = Binding<String>(
                        get: { runtimeCommand[rt.id] ?? (rt.command ?? "") },
                        set: { runtimeCommand[rt.id] = $0 }
                    )
                    HStack(spacing: 12) {
                        Toggle(isOn: enabledBinding) {
                            VStack(alignment: .leading, spacing: 2) {
                                HStack(spacing: 6) {
                                    Text(rt.label).font(.headline)
                                    Text(rt.installed ? "Installed" : "Not found")
                                        .font(.caption2.weight(.medium))
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 2)
                                        .background((rt.installed ? Color.green : Color.orange).opacity(0.18))
                                        .foregroundStyle(rt.installed ? .green : .orange)
                                        .clipShape(Capsule())
                                }
                                Text(rt.id).font(.caption).foregroundStyle(.secondary)
                            }
                            .frame(width: 170, alignment: .leading)
                        }
                        .toggleStyle(.switch)

                        VStack(alignment: .leading, spacing: 2) {
                            Text("Default Model").font(.caption2).foregroundStyle(.secondary)
                            TextField("Harness default", text: modelBinding)
                                .textFieldStyle(.roundedBorder)
                                .disabled(!(runtimeEnabled[rt.id] ?? rt.isEnabled))
                        }
                        .frame(minWidth: 220)

                        VStack(alignment: .leading, spacing: 2) {
                            Text("Executable").font(.caption2).foregroundStyle(.secondary)
                            TextField(rt.id, text: commandBinding)
                                .textFieldStyle(.roundedBorder)
                                .frame(width: 140)
                                .disabled(!(runtimeEnabled[rt.id] ?? rt.isEnabled))
                        }
                    }
                    .padding(.vertical, 4)
                    if rt.id != roster.runtimes.last?.id { Divider() }
                }
            }
            .padding(10)
        }
    }

    private func agentsSection(_ roster: Roster) -> some View {
        GroupBox("Per-Agent Overrides") {
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    TextField("Filter agents by name, role, or team...", text: $agentFilter)
                        .textFieldStyle(.roundedBorder)
                        .frame(maxWidth: 320)
                    Spacer()
                    Text("\(filteredAgents.count) agents").font(.caption).foregroundStyle(.secondary)
                }
                Divider()
                ForEach(filteredAgents) { agent in
                    let rtBinding = Binding<String>(
                        get: { agentRuntime[agent.name] ?? "" },
                        set: { agentRuntime[agent.name] = $0 }
                    )
                    let modelBinding = Binding<String>(
                        get: { agentModel[agent.name] ?? "" },
                        set: { agentModel[agent.name] = $0 }
                    )
                    HStack(spacing: 12) {
                        VStack(alignment: .leading, spacing: 1) {
                            Text(agent.displayName).font(.subheadline.weight(.medium))
                            Text(agent.team_name).font(.caption2).foregroundStyle(.secondary)
                        }
                        .frame(width: 140, alignment: .leading)

                        Picker("", selection: rtBinding) {
                            Text("Global default").tag("")
                            ForEach(enabledRuntimes) { rt in
                                Text(rt.label).tag(rt.id)
                            }
                        }
                        .labelsHidden()
                        .frame(width: 160)

                        TextField("Harness default model", text: modelBinding)
                            .textFieldStyle(.roundedBorder)

                        if !(agentRuntime[agent.name] ?? "").isEmpty || !(agentModel[agent.name] ?? "").isEmpty {
                            Button("Reset") {
                                agentRuntime[agent.name] = ""
                                agentModel[agent.name] = ""
                            }
                            .controlSize(.small)
                        }
                    }
                }
            }
            .padding(10)
        }
    }

    private func syncFromRoster(_ roster: Roster) {
        loadedVault = roster.vault
        defaultRuntime = roster.default_runtime ?? ""
        ticketMachine = roster.ticket_machine ?? ""
        terminalSetting = roster.terminal_setting ?? "auto"
        openSetting = roster.open_setting ?? "tab"
        runtimeEnabled = Dictionary(uniqueKeysWithValues: roster.runtimes.map { ($0.id, $0.isEnabled) })
        runtimeModel = Dictionary(uniqueKeysWithValues: roster.runtimes.map { ($0.id, $0.model) })
        runtimeProvider = Dictionary(uniqueKeysWithValues: roster.runtimes.map { ($0.id, $0.provider) })
        runtimeCommand = Dictionary(uniqueKeysWithValues: roster.runtimes.map { ($0.id, $0.command ?? "") })
        agentRuntime = Dictionary(uniqueKeysWithValues: roster.agents.map { ($0.name, $0.override_runtime ?? "") })
        agentModel = Dictionary(uniqueKeysWithValues: roster.agents.map { ($0.name, $0.override_model ?? "") })
    }

    private func save(_ roster: Roster) {
        saving = true
        statusText = "Saving..."
        var rts: [String: DockRuntimePatch] = [:]
        for rt in roster.runtimes {
            rts[rt.id] = DockRuntimePatch(
                enabled: runtimeEnabled[rt.id] ?? rt.isEnabled,
                model: (runtimeModel[rt.id] ?? rt.model).trimmingCharacters(in: .whitespaces),
                provider: (runtimeProvider[rt.id] ?? rt.provider).trimmingCharacters(in: .whitespaces),
                command: (runtimeCommand[rt.id] ?? (rt.command ?? "")).trimmingCharacters(in: .whitespaces)
            )
        }
        var ags: [String: DockAgentOverridePatch] = [:]
        for agent in roster.agents {
            let r = (agentRuntime[agent.name] ?? "").trimmingCharacters(in: .whitespaces)
            let m = (agentModel[agent.name] ?? "").trimmingCharacters(in: .whitespaces)
            if !r.isEmpty || !m.isEmpty {
                ags[agent.name] = DockAgentOverridePatch(
                    runtime: r.isEmpty ? nil : r,
                    model: m.isEmpty ? nil : m
                )
            }
        }
        let patch = DockConfigPatch(
            defaultRuntime: defaultRuntime,
            ticketMachine: ticketMachine.trimmingCharacters(in: .whitespaces),
            terminal: terminalSetting,
            open: openSetting,
            runtimes: rts,
            agents: ags
        )
        store.saveConfig(patch) { result in
            saving = false
            switch result {
            case .success:
                statusText = "Saved to secondbrain.json."
            case .failure(let err):
                statusText = "Save failed: \(err.localizedDescription)"
            }
        }
    }
}
