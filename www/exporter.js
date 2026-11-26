import * as THREE from 'three';

const SHAPE_TOKENS = { Ball: 0, Block: 1, Cylinder: 2 };

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function hexToColor3Uint8(hex) {
  const clean = (hex || '#a3a2a5').replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return ((0xff << 24) | (r << 16) | (g << 8) | b) >>> 0;
}

function serializePart(mesh, index) {
  const data = mesh.userData;
  const pos = mesh.position;
  const size = mesh.scale;
  const rotMatrix = new THREE.Matrix4().makeRotationFromQuaternion(mesh.quaternion);
  const e = rotMatrix.elements;
  const colorUint8 = hexToColor3Uint8(data.colorHex);
  const shapeToken = SHAPE_TOKENS[data.shape] ?? 1;

  return `
    <Item class="Part" referent="RBXPART${index}">
      <Properties>
        <string name="Name">${escapeXml(data.partName || 'Part')}</string>
        <bool name="Anchored">${data.anchored ? 'true' : 'false'}</bool>
        <bool name="CanCollide">${data.canCollide ? 'true' : 'false'}</bool>
        <float name="Transparency">${Number(data.transparency || 0).toFixed(3)}</float>
        <Color3uint8 name="Color3uint8">${colorUint8}</Color3uint8>
        <token name="shape">${shapeToken}</token>
        <token name="TopSurface">0</token>
        <token name="BottomSurface">0</token>
        <CoordinateFrame name="CFrame">
          <X>${pos.x.toFixed(4)}</X>
          <Y>${pos.y.toFixed(4)}</Y>
          <Z>${pos.z.toFixed(4)}</Z>
          <R00>${e[0].toFixed(6)}</R00>
          <R01>${e[4].toFixed(6)}</R01>
          <R02>${e[8].toFixed(6)}</R02>
          <R10>${e[1].toFixed(6)}</R10>
          <R11>${e[5].toFixed(6)}</R11>
          <R12>${e[9].toFixed(6)}</R12>
          <R20>${e[2].toFixed(6)}</R20>
          <R21>${e[6].toFixed(6)}</R21>
          <R22>${e[10].toFixed(6)}</R22>
        </CoordinateFrame>
        <Vector3 name="size">
          <X>${Math.max(0.1, size.x).toFixed(4)}</X>
          <Y>${Math.max(0.1, size.y).toFixed(4)}</Y>
          <Z>${Math.max(0.1, size.z).toFixed(4)}</Z>
        </Vector3>
      </Properties>
    </Item>`;
}

export function buildRbxlxXml(parts, scripts = []) {
  const partsXml = parts.map((mesh, i) => serializePart(mesh, i + 1)).join('\n');
  const scriptsXml = scripts
    .map((s, i) => {
      const safeSource = (s.source || '').replace(/\]\]>/g, ']]]]><![CDATA[>');
      return `
    <Item class="Script" referent="RBXSCR${i + 1}">
      <Properties>
        <string name="Name">${escapeXml(s.name || 'Script')}</string>
        <ProtectedString name="Source"><![CDATA[${safeSource}]]></ProtectedString>
      </Properties>
    </Item>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="utf-8"?>
<roblox xmlns:xmime="http://www.w3.org/2005/05/xmlmime" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://www.roblox.com/roblox.xsd" version="4">
  <External>null</External>
  <External>nil</External>
  <Item class="Workspace" referent="RBXWORKSPACE">
    <Properties>
      <string name="Name">Workspace</string>
    </Properties>
    ${partsXml}
  </Item>
  <Item class="ServerScriptService" referent="RBXSSS">
    <Properties>
      <string name="Name">ServerScriptService</string>
    </Properties>
    ${scriptsXml}
  </Item>
</roblox>`;
}

export async function exportRbxlx(parts, scripts, filename = 'mobile-studio.rbxlx') {
  const xml = buildRbxlxXml(parts, scripts);
  const file = new File([xml], filename, { type: 'application/xml' });

  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    await navigator.share({ files: [file], title: filename });
    return;
  }

  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function publishToRoblox({ universeId, placeId, apiKey, parts, scripts }) {
  const xml = buildRbxlxXml(parts, scripts);
  const endpoint = `https://apis.roblox.com/universes/v1/${encodeURIComponent(universeId)}/places/${encodeURIComponent(placeId)}/versions?versionType=Published`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'Content-Type': 'application/xml'
    },
    body: xml
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`HTTP ${response.status}: ${errText || 'فشل الرفع'}`);
  }

  return response.json();
}