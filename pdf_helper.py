#!/usr/bin/env python3
"""
RecibosPlus - PDF Helper
Splits multi-page PDFs by CUIL and extracts CUIL from PDF content.
Called from PHP via exec().

Usage:
  python3 pdf_helper.py split <input.pdf> <output_dir>
    → Splits each page into separate files named by CUIL
  
  python3 pdf_helper.py extract_cuil <input.pdf>
    → Prints CUIL found in first page

  python3 pdf_helper.py embed_signature <input.pdf> <signature.png> <output.pdf>
    → Embeds signature image at "Firma del Empleado" position
"""

import sys
import os
import re
import json

def extract_cuil_from_text(text):
    """Extract CUIL (XX-XXXXXXXX-X format or 11 digits) from text."""
    # Try formatted CUIL near C.U.I.L label first
    # The text has lines like: "25 Ceballos , Raul Horacio 20-17908365-6"
    # And also: "C.U.I.T. : 30-70173660-1" (this is CUIT, not CUIL)
    
    # Find all XX-XXXXXXXX-X patterns
    all_cuils = re.findall(r'(\d{2})-(\d{7,8})-(\d)', text)
    
    # Filter to employee CUILs (start with 20,23,24,27) - exclude CUIT (30,33)
    employee_cuils = []
    for prefix, mid, check in all_cuils:
        if prefix in ('20', '23', '24', '27'):
            cuil = prefix + mid + check
            if len(cuil) == 11:
                employee_cuils.append(cuil)
    
    if employee_cuils:
        return employee_cuils[0]
    
    # Fallback: try any 11-digit number starting with employee prefixes
    clean = re.sub(r'[\-\s]', '', text)
    matches = re.findall(r'\b((?:20|23|24|27)\d{9})\b', clean)
    if matches:
        return matches[0]
    
    return None

def extract_cuil_formatted(text):
    """Extract employee CUIL in XX-XXXXXXXX-X format (only 20,23,24,27 prefixes)."""
    matches = re.findall(r'(\d{2})-(\d{7,8})-(\d)', text)
    for prefix, mid, check in matches:
        if prefix in ('20', '23', '24', '27') and len(prefix + mid + check) == 11:
            return f"{prefix}-{mid}-{check}"
    return None

def split_pdf(input_path, output_dir):
    """Split a multi-page PDF into individual files by CUIL."""
    import pdfplumber
    from pypdf import PdfReader, PdfWriter
    
    os.makedirs(output_dir, exist_ok=True)
    
    reader = PdfReader(input_path)
    results = []
    
    for i, page in enumerate(reader.pages):
        # Extract text using pdfplumber for better accuracy
        with pdfplumber.open(input_path) as pdf:
            if i < len(pdf.pages):
                text = pdf.pages[i].extract_text() or ''
            else:
                text = ''
        
        cuil = extract_cuil_from_text(text)
        cuil_formatted = extract_cuil_formatted(text) or ''
        
        if cuil:
            # Write single page PDF
            writer = PdfWriter()
            writer.add_page(reader.pages[i])
            
            filename = f"{cuil}.pdf"
            filepath = os.path.join(output_dir, filename)
            
            with open(filepath, 'wb') as f:
                writer.write(f)
            
            # Extract employee name
            name_match = re.search(r'Apellido\s+y\s+nombre.*?\n\s*\d+\s+(.+?)\s+\d{2}-', text)
            if not name_match:
                name_match = re.search(r'(?:Legajo|Leg\.?).*?(?:\d+)\s+([A-Za-záéíóúñÁÉÍÓÚÑ\s,]+?)\s+(?:\d{2}-\d{7,8}-\d)', text)
            
            emp_name = name_match.group(1).strip() if name_match else ''
            
            results.append({
                'page': i + 1,
                'cuil': cuil,
                'cuil_formatted': cuil_formatted,
                'filename': filename,
                'name': emp_name
            })
        else:
            results.append({
                'page': i + 1,
                'cuil': None,
                'error': 'CUIL not found on this page'
            })
    
    return results

def extract_cuil_from_pdf(input_path):
    """Extract CUIL from PDF."""
    import pdfplumber
    
    with pdfplumber.open(input_path) as pdf:
        for page in pdf.pages:
            text = page.extract_text() or ''
            cuil = extract_cuil_from_text(text)
            if cuil:
                return cuil
    return None

def get_firma_position(input_path):
    """Find the position of 'Firma del Empleado' text in the PDF."""
    import pdfplumber
    
    with pdfplumber.open(input_path) as pdf:
        page = pdf.pages[0]
        words = page.extract_words()
        
        # Find "Firma" followed by "Empleado" (on ORIGINAL side, left half)
        page_mid = page.width / 2
        
        for i, w in enumerate(words):
            if w['text'] == 'Firma' and w['x0'] < page_mid:
                # Check if next word is "del" or "Empleado"
                for j in range(i+1, min(i+4, len(words))):
                    if words[j]['text'] == 'Empleado' and words[j]['x0'] < page_mid:
                        # Signature area is above "Firma del Empleado" text
                        return {
                            'x': w['x0'],
                            'y': w['top'] - 50,  # Above the text
                            'width': 150,
                            'height': 40,
                            'page_width': page.width,
                            'page_height': page.height,
                            'text_y': w['top']
                        }
    return None



def extract_text(input_path):
    """Extract all text from PDF (all pages concatenated)."""
    import pdfplumber
    text = ''
    with pdfplumber.open(input_path) as pdf:
        for page in pdf.pages:
            text += (page.extract_text() or '') + '\n'
    return text

def detect_sig_side(input_path):
    """Detect if 'Firma del Empleado/Trabajador' is on the left or right half of the PDF.
    Returns 'left' or 'right'. Falls back to 'right' if not found."""
    import pdfplumber
    
    keywords = ['firma', 'empleado', 'trabajador']
    
    with pdfplumber.open(input_path) as pdf:
        page = pdf.pages[0]
        page_mid = page.width / 2
        words = page.extract_words()
        
        # Look for "Firma" and nearby "Empleado" or "Trabajador"
        for i, w in enumerate(words):
            if w['text'].lower() == 'firma':
                # Check nearby words (next 5) for "empleado" or "trabajador"
                for j in range(i+1, min(i+6, len(words))):
                    if words[j]['text'].lower() in ('empleado', 'trabajador'):
                        # Found it — determine side
                        x = w['x0']
                        side = 'left' if x < page_mid else 'right'
                        return {'ok': True, 'side': side, 'x': x, 'page_width': page.width, 'page_mid': page_mid}
        
        # Also try "Firma del" together  
        text = page.extract_text() or ''
        lines_with_firma = [l for l in text.split('\n') if 'firma' in l.lower() and ('empleado' in l.lower() or 'trabajador' in l.lower())]
        if lines_with_firma:
            # Try to find the word position
            for w in words:
                if w['text'].lower() == 'firma':
                    side = 'left' if w['x0'] < page_mid else 'right'
                    return {'ok': True, 'side': side, 'detected_by': 'line_match'}
        
        # Fallback: not found, default right
        return {'ok': True, 'side': 'right', 'detected_by': 'default'}

def extract_constancia_data(input_path):
    """
    Extrae datos específicos de una Constancia del Trabajador ARCA (Alta/Baja).
    Usa pdfplumber para máxima compatibilidad (no requiere pdftotext).
    
    Retorna dict con:
      cuil          : str  '20-39561856-4' (formateado) o '' si no encontró
      cuil_raw      : str  '20395618564' (solo dígitos) o ''
      dni           : str  '39561856' o ''
      name          : str  'TORRES AXEL MIGUEL' o ''
      employer_cuit : str  '2343084582-9' (formateado) o ''
      employer_cuit_raw: str '23430845829' o ''
      doc_type      : str  'alta' | 'baja' | 'constancia' | 'unknown'
    """
    import pdfplumber, re

    result = {
        'cuil': '', 'cuil_raw': '', 'dni': '',
        'name': '', 'employer_cuit': '', 'employer_cuit_raw': '',
        'doc_type': 'unknown'
    }

    try:
        with pdfplumber.open(input_path) as pdf:
            if not pdf.pages:
                return result
            # Usar solo la primera página (contiene toda la info necesaria)
            text = pdf.pages[0].extract_text() or ''
    except Exception as e:
        return {**result, 'error': str(e)}

    lines = text.splitlines()

    # ── Tipo de documento ────────────────────────────────────────────────────
    # Buscar en las primeras 5 líneas donde aparece "Alta" o "Baja" como título
    result['doc_type'] = 'constancia'  # default si es constancia pero sin tipo claro
    for line in lines[:8]:
        line_stripped = line.strip()
        if line_stripped.lower() == 'alta':
            result['doc_type'] = 'alta'
            break
        if line_stripped.lower() == 'baja':
            result['doc_type'] = 'baja'
            break

    # ── CUIL del empleado ────────────────────────────────────────────────────
    # Buscar "CUIL: 20-39561856-4" explícito
    cuil_match = re.search(r'CUIL\s*[:\-]?\s*(\d{2})-(\d{7,8})-(\d)', text, re.IGNORECASE)
    if cuil_match:
        raw = cuil_match.group(1) + cuil_match.group(2) + cuil_match.group(3)
        if len(raw) == 11 and cuil_match.group(1) in ('20','23','24','27'):
            result['cuil_raw'] = raw
            result['cuil']     = f"{cuil_match.group(1)}-{cuil_match.group(2)}-{cuil_match.group(3)}"
            result['dni']      = cuil_match.group(2)  # 8 dígitos del medio

    # ── Nombre del empleado ──────────────────────────────────────────────────
    # Buscar "Apellido y nombre: TORRES AXEL MIGUEL" — solo hasta fin de línea
    name_match = re.search(r'Apellido\s+y\s+nombre\s*[:\-]?\s*([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑa-záéíóúñ\s,\.]{3,60}?)(?:\s*\n|\s*$|\s*CUIL)', text, re.IGNORECASE)
    if name_match:
        result['name'] = name_match.group(1).strip()

    # ── CUIT del empleador ───────────────────────────────────────────────────
    # Buscar "CUIT: 23-43084582-9" (cerca de "Empleador")
    cuit_match = re.search(r'CUIT\s*[:\-]?\s*(\d{2})-(\d{7,8})-(\d)', text, re.IGNORECASE)
    if cuit_match:
        raw = cuit_match.group(1) + cuit_match.group(2) + cuit_match.group(3)
        if len(raw) == 11:
            result['employer_cuit_raw'] = raw
            result['employer_cuit']     = f"{cuit_match.group(1)}-{cuit_match.group(2)}-{cuit_match.group(3)}"

    return result


def embed_signature(input_path, signature_path, output_path):
    """Embed a signature image into the PDF at 'Firma del Empleado' position."""
    from pypdf import PdfReader, PdfWriter
    from reportlab.pdfgen import canvas as rl_canvas
    from reportlab.lib.utils import ImageReader
    import io
    
    # Get signature position
    pos = get_firma_position(input_path)
    if not pos:
        return {'ok': False, 'error': 'Could not find "Firma del Empleado" position'}
    
    reader = PdfReader(input_path)
    page = reader.pages[0]
    
    page_width = float(page.mediabox.width)
    page_height = float(page.mediabox.height)
    
    # Create overlay with signature
    packet = io.BytesIO()
    c = rl_canvas.Canvas(packet, pagesize=(page_width, page_height))
    
    try:
        img = ImageReader(signature_path)
        # Position: above "Firma del Empleado" text
        # In reportlab, y=0 is bottom, in pdfplumber y=0 is top
        # Ajuste pedido: un poco más arriba y ~5% más a la derecha.
        sig_x = pos['x'] + 20
        sig_y = page_height - pos['text_y'] + 15  # Convert coordinate system
        sig_w = 160
        sig_h = 45
        
        c.drawImage(img, sig_x, sig_y, width=sig_w, height=sig_h, 
                     preserveAspectRatio=True, mask='auto')
    except Exception as e:
        return {'ok': False, 'error': f'Error drawing signature: {str(e)}'}
    
    c.save()
    packet.seek(0)
    
    # Merge overlay with original
    overlay_reader = PdfReader(packet)
    overlay_page = overlay_reader.pages[0]
    
    writer = PdfWriter()
    page.merge_page(overlay_page)
    writer.add_page(page)
    
    with open(output_path, 'wb') as f:
        writer.write(f)
    
    return {'ok': True, 'output': output_path}

if __name__ == '__main__':
    if len(sys.argv) < 2:
        print(json.dumps({'ok': False, 'error': 'No command specified'}))
        sys.exit(1)
    
    command = sys.argv[1]
    
    try:
        if command == 'split':
            if len(sys.argv) < 4:
                print(json.dumps({'ok': False, 'error': 'Usage: split <input.pdf> <output_dir>'}))
                sys.exit(1)
            results = split_pdf(sys.argv[2], sys.argv[3])
            print(json.dumps({'ok': True, 'results': results}))
        
        elif command == 'extract_cuil':
            if len(sys.argv) < 3:
                print(json.dumps({'ok': False, 'error': 'Usage: extract_cuil <input.pdf>'}))
                sys.exit(1)
            cuil = extract_cuil_from_pdf(sys.argv[2])
            print(json.dumps({'ok': True, 'cuil': cuil}))
        
        elif command == 'get_firma_pos':
            if len(sys.argv) < 3:
                print(json.dumps({'ok': False, 'error': 'Usage: get_firma_pos <input.pdf>'}))
                sys.exit(1)
            pos = get_firma_position(sys.argv[2])
            print(json.dumps({'ok': True, 'position': pos}))
        
        elif command == 'extract_text':
            if len(sys.argv) < 3:
                print(json.dumps({'ok': False, 'error': 'Usage: extract_text <input.pdf>'}))
                sys.exit(1)
            text = extract_text(sys.argv[2])
            # Print raw text (not JSON) so PHP can use it directly
            print(text)
            sys.exit(0)
        
        elif command == 'detect_sig_side':
            if len(sys.argv) < 3:
                print(json.dumps({'ok': False, 'error': 'Usage: detect_sig_side <input.pdf>'}))
                sys.exit(1)
            result = detect_sig_side(sys.argv[2])
            print(json.dumps(result))
        
        elif command == 'extract_constancia_data':
            if len(sys.argv) < 3:
                print(json.dumps({'ok': False, 'error': 'Usage: extract_constancia_data <input.pdf>'}))
                sys.exit(1)
            data = extract_constancia_data(sys.argv[2])
            print(json.dumps({'ok': True, **data}))
        
        elif command == 'embed_signature':
            if len(sys.argv) < 5:
                print(json.dumps({'ok': False, 'error': 'Usage: embed_signature <input.pdf> <signature.png> <output.pdf>'}))
                sys.exit(1)
            result = embed_signature(sys.argv[2], sys.argv[3], sys.argv[4])
            print(json.dumps(result))
        
        else:
            print(json.dumps({'ok': False, 'error': f'Unknown command: {command}'}))
            sys.exit(1)
    
    except Exception as e:
        print(json.dumps({'ok': False, 'error': str(e)}))
        sys.exit(1)
