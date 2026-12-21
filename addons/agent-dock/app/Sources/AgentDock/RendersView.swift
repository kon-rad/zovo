import SwiftUI
import AppKit

private struct RenderJob: Decodable, Identifiable {
    let id, title, owner, state, reason, after, handoff, artifact, directory: String
    let memory_gb, disk_gb, idle_minutes: Double
    let inputs: [String]
    let finished: String?
}

private func loadRenders() throws -> [RenderJob] {
    let task = Process()
    task.executableURL = FileManager.default.homeDirectoryForCurrentUser
        .appendingPathComponent(".local/bin/render-queue")
    task.arguments = ["list", "--json"]
    let pipe = Pipe()
    task.standardOutput = pipe
    try task.run()
    let data = pipe.fileHandleForReading.readDataToEndOfFile()
    task.waitUntilExit()
    guard task.terminationStatus == 0 else { throw CocoaError(.fileReadUnknown) }
    return try JSONDecoder().decode([RenderJob].self, from: data)
}

struct RendersView: View {
    let search: String
    @State private var jobs: [RenderJob] = []
    @State private var problem = ""
    @State private var selection: String?

    private var filtered: [RenderJob] {
        jobs.filter { search.isEmpty || [$0.title, $0.owner, $0.id, $0.state]
            .joined(separator: " ").localizedCaseInsensitiveContains(search) }
    }

    var body: some View {
        VStack(alignment: .leading) {
            HStack {
                Text("Local renders").font(.title2.bold())
                Spacer()
                Text("One at a time  ·  " + String(jobs.filter { $0.state == "queued" }.count) + " queued")
                    .foregroundStyle(.secondary)
            }.padding(.horizontal)
            if !problem.isEmpty {
                Text(problem).foregroundStyle(.orange).padding()
            } else if filtered.isEmpty {
                ContentUnavailableView("No matching renders", systemImage: "film.stack",
                    description: Text("Use render-queue example in Terminal for a batch template."))
            } else {
                HSplitView {
                    List(filtered, selection: $selection) { job in
                        VStack(alignment: .leading, spacing: 5) {
                            HStack {
                                Text(job.title).font(.headline).lineLimit(1)
                                Spacer()
                                Text(job.state.capitalized).font(.caption.bold())
                                    .foregroundStyle(job.state == "done" ? Color.green :
                                        ["failed", "interrupted"].contains(job.state) ? .orange : .primary)
                            }
                            Text(job.owner + "  ·  " + job.after).font(.caption)
                            if !job.reason.isEmpty { Text(job.reason).font(.caption).lineLimit(2) }
                        }.padding(.vertical, 5).tag(job.id)
                    }.frame(minWidth: 280)
                    if let job = filtered.first(where: { $0.id == selection }) ?? filtered.first {
                        ScrollView {
                            VStack(alignment: .leading, spacing: 12) {
                                Text(job.title).font(.title3.bold())
                                Text(job.id + "  ·  " + job.owner).font(.system(.caption, design: .monospaced))
                                Text(job.handoff)
                                Divider()
                                Text("Earliest start  " + job.after)
                                if let finished = job.finished { Text("Finished  " + finished) }
                                Text("Memory \(job.memory_gb, specifier: "%g") GB  ·  Disk \(job.disk_gb, specifier: "%g") GiB")
                                Text("Idle for \(job.idle_minutes, specifier: "%g") minutes")
                                ForEach(job.inputs, id: \.self) { path in Text(path).font(.caption) }
                                if !job.reason.isEmpty { Text(job.reason).foregroundStyle(.orange) }
                                Divider()
                                Text(job.artifact).font(.caption)
                                HStack {
                                    Button("Show output") {
                                        NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: job.artifact)])
                                    }.disabled(job.state != "done")
                                    Button("Open log") {
                                        NSWorkspace.shared.open(URL(fileURLWithPath: job.directory + "/run.log"))
                                    }.disabled(!FileManager.default.fileExists(atPath: job.directory + "/run.log"))
                                }
                            }.textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading).padding()
                        }.frame(minWidth: 290)
                    }
                }
            }
        }.padding(.top).task {
            while !Task.isCancelled {
                do {
                    jobs = try await Task.detached { try loadRenders() }.value
                    problem = ""
                } catch {
                    problem = "Cannot read the queue. Check ~/.local/bin/render-queue and its Python installation."
                }
                try? await Task.sleep(for: .seconds(5))
            }
        }
    }
}
