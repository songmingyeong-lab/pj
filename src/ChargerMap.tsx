import { useEffect, useMemo, useRef, useState } from 'react';
import * as L from 'leaflet';
import type { FeatureCollection, Point } from 'geojson';
import 'leaflet/dist/leaflet.css';

type ChargerProperties = {
  name: string;
  region: string;
  district: string;
  address: string;
  description: string;
  phone: string;
  availableCount: string;
};

type ChargerCollection = FeatureCollection<Point, ChargerProperties>;

const locationCsvUrl = new URL('../data/location.csv', import.meta.url).href;

const parseCsv = (text: string) => {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    const nextCharacter = text[index + 1];

    if (character === '"') {
      if (quoted && nextCharacter === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === ',' && !quoted) {
      row.push(field);
      field = '';
    } else if ((character === '\n' || character === '\r') && !quoted) {
      if (character === '\r' && nextCharacter === '\n') {
        index += 1;
      }
      row.push(field);
      if (row.some((value) => value.length > 0)) {
        rows.push(row);
      }
      row = [];
      field = '';
    } else {
      field += character;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
};

const toGeoJson = (csvText: string): ChargerCollection => {
  const rows = parseCsv(csvText);
  const headers = rows[0]?.map((header) => header.replace(/^\uFEFF/, '').trim()) ?? [];
  const column = (name: string) => headers.indexOf(name);
  const latitudeIndex = column('위도');
  const longitudeIndex = column('경도');

  if (latitudeIndex < 0 || longitudeIndex < 0) {
    throw new Error('CSV에서 위도 또는 경도 필드를 찾지 못했습니다.');
  }

  const valueAt = (row: string[], name: string) => {
    const index = column(name);
    return index >= 0 ? (row[index] ?? '').trim() : '';
  };

  return {
    type: 'FeatureCollection',
    features: rows.slice(1).flatMap((row, index) => {
      const latitude = Number(row[latitudeIndex]);
      const longitude = Number(row[longitudeIndex]);

      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        return [];
      }

      return [{
        type: 'Feature' as const,
        id: index,
        geometry: {
          type: 'Point' as const,
          coordinates: [longitude, latitude],
        },
        properties: {
          name: valueAt(row, '시설명'),
          region: valueAt(row, '시도명'),
          district: valueAt(row, '시군구명'),
          address: valueAt(row, '소재지도로명주소') || valueAt(row, '소재지지번주소'),
          description: valueAt(row, '설치장소설명'),
          phone: valueAt(row, '관리기관전화번호'),
          availableCount: valueAt(row, '동시사용가능대수'),
        },
      }];
    }),
  };
};

const createPopup = (properties: ChargerProperties) => {
  const container = document.createElement('div');
  container.className = 'charger-popup';

  const title = document.createElement('strong');
  title.textContent = properties.name || '전동휠체어 급속충전기';
  container.appendChild(title);

  const details = [
    properties.address,
    properties.description ? `설치 위치: ${properties.description}` : '',
    properties.availableCount ? `동시 사용: ${properties.availableCount}대` : '',
    properties.phone ? `전화: ${properties.phone}` : '',
  ].filter(Boolean);

  for (const detail of details) {
    const paragraph = document.createElement('p');
    paragraph.textContent = detail;
    container.appendChild(paragraph);
  }

  return container;
};

function ChargerMap() {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerLayerRef = useRef<L.GeoJSON | null>(null);
  const [locations, setLocations] = useState<ChargerCollection>({ type: 'FeatureCollection', features: [] });
  const [selectedRegion, setSelectedRegion] = useState('전체');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const loadLocations = async () => {
      try {
        const response = await fetch(locationCsvUrl);
        if (!response.ok) {
          throw new Error(`위치 데이터 요청에 실패했습니다. (${response.status})`);
        }
        setLocations(toGeoJson(await response.text()));
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : '위치 데이터를 읽지 못했습니다.');
      } finally {
        setLoading(false);
      }
    };

    void loadLocations();
  }, []);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) {
      return;
    }

    const map = L.map(mapContainerRef.current, { preferCanvas: true }).setView([36.35, 127.8], 7);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  const regions = useMemo(() => (
    [...new Set(locations.features.map((feature) => feature.properties.region).filter(Boolean))]
      .sort((first, second) => first.localeCompare(second, 'ko'))
  ), [locations]);

  const filteredLocations = useMemo<ChargerCollection>(() => ({
    type: 'FeatureCollection',
    features: selectedRegion === '전체'
      ? locations.features
      : locations.features.filter((feature) => feature.properties.region === selectedRegion),
  }), [locations, selectedRegion]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) {
      return;
    }

    markerLayerRef.current?.removeFrom(map);
    const markerLayer = L.geoJSON(filteredLocations, {
      pointToLayer: (_feature, latLng) => L.circleMarker(latLng, {
        radius: 6,
        weight: 1.5,
        color: '#1d4ed8',
        fillColor: '#3b82f6',
        fillOpacity: 0.8,
      }),
      onEachFeature: (feature, layer) => {
        layer.bindPopup(createPopup(feature.properties));
      },
    }).addTo(map);
    markerLayerRef.current = markerLayer;

    const bounds = markerLayer.getBounds();
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [24, 24], maxZoom: 13 });
    }
  }, [filteredLocations]);

  return (
    <div className="charger-page">
      <div className="charger-page-heading">
        <div>
          <h2>전국전동휠체어급속충전기 위치</h2>
          <p>CSV의 위도·경도를 EPSG:4326 GeoJSON으로 변환해 표시합니다.</p>
        </div>
        <span className="charger-count">{filteredLocations.features.length.toLocaleString()}개소</span>
      </div>

      <div className="charger-layout">
        <aside className="charger-sidebar">
          <label htmlFor="charger-region">지역 선택</label>
          <select
            id="charger-region"
            value={selectedRegion}
            onChange={(event) => setSelectedRegion(event.target.value)}
          >
            <option value="전체">전체</option>
            {regions.map((region) => <option key={region} value={region}>{region}</option>)}
          </select>
          <p className="charger-sidebar-help">지역을 선택하면 해당 지역의 충전기만 지도에 표시됩니다.</p>
        </aside>

        <section className="charger-map-panel" aria-label="전국 전동휠체어 급속충전기 지도">
          {loading ? <div className="charger-map-status">위치 데이터를 불러오는 중입니다.</div> : null}
          {error ? <div className="charger-map-status error">{error}</div> : null}
          <div ref={mapContainerRef} className="charger-map" />
        </section>
      </div>
    </div>
  );
}

export default ChargerMap;
