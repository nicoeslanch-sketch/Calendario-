"""Preparar DOTACION VIG para la importación privada del módulo comercial."""
import argparse
import datetime
import json
import pathlib
import unicodedata
import uuid

import xlrd

LEADS = {"PIONEROS": {"BRAVO", "RODOLFO"}, "MATRIX": {"SEGURA", "MAURICIO"}, "OLIMPO": {"OLMEDO", "MANUEL"}}
STATES = {"VIGENTE": "Activo", "LICENCIA": "Licencia", "VACACIONES": "Vacaciones", "CURSO": "Curso"}


def normalize(value):
    return "".join(c for c in unicodedata.normalize("NFD", str(value).strip().upper()) if not unicodedata.combining(c))


def identifier(value):
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return str(value).strip().upper().replace(".", "").replace("-", "")


def prepare(path, unit, effective):
    sheet = xlrd.open_workbook(str(path), on_demand=True).sheet_by_name("DOTACION VIG")
    headers = next(i for i in range(min(25, sheet.nrows)) if "Nombre Jefe Ventas" in sheet.row_values(i))
    rows = [dict(zip(sheet.row_values(headers), sheet.row_values(i))) for i in range(headers + 1, sheet.nrows)]
    chosen = [r for r in rows if LEADS[unit] <= set(normalize(r["Nombre Jefe Ventas"]).split())]
    if not chosen:
        raise ValueError("No se encontró la jefatura seleccionada")
    def uid(value):
        if not identifier(value):
            raise ValueError("Falta un identificador de integrante")
        return str(uuid.uuid5(uuid.NAMESPACE_URL, "pdr:staff:" + unit + ":" + identifier(value)))
    members = []
    for row in chosen:
        role = normalize(row["Nombre Centro Costo"])
        if role not in ("COORDINADORES COMERCIALES", "VENDEDORES TRADICIONALES"):
            raise ValueError("Centro de costo sin clasificación")
        state = STATES.get(normalize(row["Estado"]))
        if not state:
            raise ValueError("Estado laboral sin equivalencia")
        members.append(dict(id=uid(row["RUT"]), name=str(row["Nombre"]).strip(), effective=effective,
                            status=state, parent=None if role == "COORDINADORES COMERCIALES" else uid(row["Rut Sup."])))
    if len({m["id"] for m in members}) != len(members):
        raise ValueError("Identificadores duplicados en la unidad")
    parents = {m["id"] for m in members if not m["parent"]}
    if any(m["parent"] and m["parent"] not in parents for m in members):
        raise ValueError("La dotación contiene ejecutivos sin coordinador vigente")
    return {"unit": unit, "members": sorted(members, key=lambda m: (m["parent"] is not None, m["name"]))}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workbook", type=pathlib.Path)
    parser.add_argument("--unit", choices=LEADS, required=True)
    parser.add_argument("--effective", type=datetime.date.fromisoformat, required=True)
    parser.add_argument("--out", type=pathlib.Path, help="Archivo privado de importación, fuera del repositorio")
    args = parser.parse_args()
    result = prepare(args.workbook, args.unit, args.effective.isoformat())
    if args.out:
        dest = args.out.resolve()
        repo = pathlib.Path(__file__).resolve().parents[1]
        if dest.is_relative_to(repo):
            raise ValueError("Selecciona un destino privado fuera del repositorio")
        with dest.open("x", encoding="utf-8") as out:
            json.dump(result, out, ensure_ascii=False)
    coords = sum(m["parent"] is None for m in result["members"])
    print(f"{args.unit}: {coords} coordinadores y {len(result['members']) - coords} ejecutivos")
