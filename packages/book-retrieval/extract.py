"""Isolated stdin-only extractor. No filesystem extraction or external entities."""
import io
import json
import re
import resource
import stat
import sys
import zipfile
from pathlib import PurePosixPath
from xml.etree import ElementTree as ET

if sys.platform == "linux":
    resource.setrlimit(resource.RLIMIT_AS, (512 * 1024**2,) * 2)
resource.setrlimit(resource.RLIMIT_CPU, (55, 55))


def require(ok):
    if not ok:
        raise ValueError("invalid input")


def path(name):
    require(name and not name.startswith("/") and not re.search(r"[:%\\?#]", name))
    require(".." not in name.split("/"))
    return str(PurePosixPath(name))


def tag(node):
    return node.tag.split("}")[-1].lower()


def epub(data):
    archive = zipfile.ZipFile(io.BytesIO(data))
    entries = archive.infolist()
    require(len(entries) <= 2000 and sum(i.file_size for i in entries) <= 50 * 1024**2)
    files = {}
    for entry in entries:
        name = path(entry.filename)
        require(name not in files and not entry.flag_bits & 1)
        require(stat.S_IFMT(entry.external_attr >> 16) in (0, stat.S_IFREG, stat.S_IFDIR))
        require(name.lower() != "meta-inf/encryption.xml")
        require(not name.lower().endswith((".js", ".svg", ".css")))
        files[name] = archive.read(entry)
    require(files["mimetype"] == b"application/epub+zip")

    def xml(name):
        source = files[name].decode("utf-8-sig")
        require(not re.search(r"<!ENTITY|<!DOCTYPE[^>]*[\[\s](SYSTEM|PUBLIC)|\x00", source, re.I))
        root = ET.fromstring(source)
        for node in root.iter():
            require(tag(node) not in {"script", "iframe", "object", "embed", "style", "form", "base"})
            for attr, value in node.attrib.items():
                key = attr.split("}")[-1].lower()
                require(not key.startswith("on") and key not in {"style", "srcset"})
                if key in {"href", "src", "data", "poster"}:
                    require(not re.search(r"[:\\]|^\s*//", value))
        return root

    container = xml("META-INF/container.xml")
    opf = path(next(n.attrib["full-path"] for n in container.iter() if tag(n) == "rootfile"))
    package = xml(opf)
    items = {n.attrib["id"]: path(str(PurePosixPath(opf).parent / path(n.attrib["href"])))
             for n in package.iter() if tag(n) == "item"}
    seen = set()
    for ref in package.iter():
        if tag(ref) != "itemref":
            continue
        name = items[ref.attrib["idref"]]
        require(name not in seen)
        seen.add(name)
        root = xml(name)
        blocks = []
        heading = None

        def walk(node, anchor):
            nonlocal heading
            if "hidden" in node.attrib or node.get("aria-hidden") == "true":
                return ""
            value = node.text or ""
            for idx, child in enumerate(node):
                value += walk(child, anchor + "/" + str(idx)) + (child.tail or "")
            if tag(node) in {"p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "pre"} and value.strip():
                if tag(node).startswith("h"):
                    heading = value
                blocks.append((name + "#" + anchor, heading, value))
                return ""
            return value

        walk(next(n for n in root.iter() if tag(n) == "body"), "body")
        yield from blocks


def txt(data):
    text = data.decode("utf8")
    require("\x00" not in text)
    start, heading = 0, None
    for m in re.finditer(r"^chapter[ \t]+(?:[ivxlcdm]+|\d+)\b[^\r\n]*", text, re.I | re.M):
        if m.start() > start:
            yield str(start), heading, text[start:m.start()]
        start, heading = m.start(), m.group()
    yield str(start), heading, text[start:]


def extract():
    data = sys.stdin.buffer.read(10 * 1024**2 + 1)
    require(0 < len(data) <= 10 * 1024**2)
    is_epub = sys.argv[1] == "epub"
    parts, sections, postings, chunks = [], [], {}, []
    pos = 0
    for anchor, heading, value in (epub if is_epub else txt)(data):
        if parts and is_epub:
            parts.append("\n")
            pos += 1
        parts.append(value)
        start = pos
        tokens = []
        for m in re.finditer(rb"\S+", value.encode()):
            word = m.group().decode().casefold()
            offset = start + m.start()
            tokens.append(offset)
            postings.setdefault(word, []).append(offset)
        pos += len(value.encode())
        sections.append(dict(anchor=anchor, heading=heading, start=start, end=pos))
        for i in range(0, len(tokens), 340):
            chunks.append([len(sections)-1, tokens[i], tokens[i+400] if i+400 < len(tokens) else pos])
            if i+400 >= len(tokens):
                break
        require(len(sections) <= 100000 and pos <= 50 * 1024**2)
        require(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss <
                512 * 1024 * (1024 if sys.platform == "darwin" else 1))
    require(postings)
    json.dump(dict(text="".join(parts), sections=sections, postings=postings, chunks=chunks),
              sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    extract()
