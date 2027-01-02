import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Printer,
  Pencil,
  Save,
  Upload,
  X,
  ImagePlus,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { GARMENT_SIZES, PRODUCT_TYPES } from '../../../../../shared/constants';
import { extractFirebaseErrorMessage } from '../../../../../shared/firebase';
import { safeMediaUrl, validateMediaFile } from '../../services/crmRepository';
import {
  deleteStorageObjectBestEffort,
  uploadOrderImage,
} from '../../services/firebaseRepository';
import './EventOrderSheetPreview.css';

const A4_WIDTH_PX = 794;
const A4_HEIGHT_PX = 1122;
const TEAMS_PER_PAGE = 6;

const SECTION_LABELS = {
  'T-shirt': 'Shirts (T-Shirt)',
  Tracks: 'Tracks',
  Shorts: 'Shorts',
  Jacket: 'Jackets',
};

const SPEC_HEADER_FIELDS = [
  { key: 'label', label: 'Label' },
  { key: 'ourSrc', label: 'Our Src' },
  { key: 'partyTime', label: 'Party Bk. Time', placeholder: 'e.g. 11:30 AM' },
  { key: 'factoryTime', label: 'Factory Bk. Time', placeholder: 'e.g. 02:15 PM' },
];

const SPEC_PILL_FIELDS = [
  { key: 'fabric', label: 'Fabric' },
  { key: 'collar', label: 'Collar' },
  { key: 'sleeve', label: 'Sleeve' },
  { key: 'bottom', label: 'Bottom' },
  { key: 'front', label: 'Front' },
  { key: 'back', label: 'Back Side' },
  { key: 'packing', label: 'Packing' },
  { key: 'button', label: 'Button' },
  { key: 'trackFabric1', label: 'Track / Shorts Fabric' },
  { key: 'zipperButton', label: 'Zipper / Button' },
];

function formatDisplayDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return iso || '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function getRowLabels(productType) {
  if (productType === 'Tracks' || productType === 'Shorts') {
    return { row1: 'WAIST', row2: 'T-SHIRT' };
  }
  return { row1: 'HALF', row2: 'FULL' };
}

function sumRow(rowMap, sizes) {
  return sizes.reduce((sum, sz) => sum + (Number(rowMap?.[sz]) || 0), 0);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildTeamGarmentSizeGrid(team, productType) {
  const found = (team?.garmentItems || []).find((g) => g.productType === productType);
  return found?.sizeGrid || { half: {}, full: {} };
}

function computeGarmentQty(sizeGrid, sizes) {
  return sumRow(sizeGrid?.half, sizes) + sumRow(sizeGrid?.full, sizes);
}

function buildEventPages(teams, sizes) {
  const pages = [];
  const sectionSummaries = [];

  for (const productType of PRODUCT_TYPES) {
    const activeTeams = [];
    const aggHalf = {};
    const aggFull = {};
    let sectionTotal = 0;

    teams.forEach((team, originalIdx) => {
      const grid = buildTeamGarmentSizeGrid(team, productType);
      const qty = computeGarmentQty(grid, sizes);
      if (qty > 0) {
        activeTeams.push({
          team,
          originalIdx,
          sizeGrid: grid,
          qty,
        });
        sectionTotal += qty;
        sizes.forEach((sz) => {
          aggHalf[sz] = (aggHalf[sz] || 0) + (Number(grid?.half?.[sz]) || 0);
          aggFull[sz] = (aggFull[sz] || 0) + (Number(grid?.full?.[sz]) || 0);
        });
      }
    });

    if (activeTeams.length === 0) continue; // Dynamic skip: omit empty garment sections

    sectionSummaries.push({
      productType,
      label: SECTION_LABELS[productType] || productType,
      teamCount: activeTeams.length,
      totalQty: sectionTotal,
      aggSizeGrid: { half: aggHalf, full: aggFull },
    });

    const totalChunks = Math.ceil(activeTeams.length / TEAMS_PER_PAGE);
    for (let c = 0; c < totalChunks; c += 1) {
      pages.push({
        productType,
        sectionLabel: SECTION_LABELS[productType] || productType,
        sectionPart: c + 1,
        sectionTotalParts: totalChunks,
        sectionTeamCount: activeTeams.length,
        sectionTotalQty: sectionTotal,
        isFirstOverall: pages.length === 0,
        isLastOfSection: c === totalChunks - 1,
        isLastOverall: false,
        rows: activeTeams.slice(c * TEAMS_PER_PAGE, (c + 1) * TEAMS_PER_PAGE),
        aggSizeGrid: { half: aggHalf, full: aggFull },
      });
    }
  }

  if (pages.length > 0) {
    pages[pages.length - 1].isLastOverall = true;
  }

  const grandTotalQty = sectionSummaries.reduce((sum, s) => sum + s.totalQty, 0);
  return { pages, sectionSummaries, grandTotalQty };
}

function renderSizeTableHtml(sizeGrid, sizes, productType, grandLabel = 'Total') {
  const { row1, row2 } = getRowLabels(productType);
  const r1Total = sumRow(sizeGrid?.half, sizes);
  const r2Total = sumRow(sizeGrid?.full, sizes);
  const grand = r1Total + r2Total;
  const headerCells = sizes.map((sz) => `<th>${escapeHtml(sz)}</th>`).join('');
  const r1Cells = sizes
    .map((sz) => {
      const v = Number(sizeGrid?.half?.[sz]) || 0;
      return `<td>${v > 0 ? v : ''}</td>`;
    })
    .join('');
  const r2Cells = sizes
    .map((sz) => {
      const v = Number(sizeGrid?.full?.[sz]) || 0;
      return `<td>${v > 0 ? v : ''}</td>`;
    })
    .join('');
  const totCells = sizes
    .map((sz) => {
      const v = (Number(sizeGrid?.half?.[sz]) || 0) + (Number(sizeGrid?.full?.[sz]) || 0);
      return `<td>${v > 0 ? v : ''}</td>`;
    })
    .join('');

  return `
    <table class="evp-size-table">
      <thead>
        <tr>
          <th class="evp-col-label">Size</th>
          ${headerCells}
          <th class="evp-col-total">Total</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td class="evp-row-label">${escapeHtml(row1)}</td>
          ${r1Cells}
          <td>${r1Total > 0 ? r1Total : ''}</td>
        </tr>
        <tr>
          <td class="evp-row-label">${escapeHtml(row2)}</td>
          ${r2Cells}
          <td>${r2Total > 0 ? r2Total : ''}</td>
        </tr>
        <tr class="evp-row-total">
          <td class="evp-row-label">${escapeHtml(grandLabel)}</td>
          ${totCells}
          <td class="evp-grand-cell">${grand}</td>
        </tr>
      </tbody>
    </table>
  `;
}

function buildPrintableHtml({ order, teams, specs, sizes, pages, sectionSummaries, grandTotalQty }) {
  const origin = window.location.origin;
  const totalPages = pages.length;

  const pagesHtml = pages
    .map((page, pageIdx) => {
      const isBottomWear = page.productType === 'Tracks' || page.productType === 'Shorts';
      const headerHtml = page.isFirstOverall
        ? `
          <div class="evp-header">
            <div class="evp-brand">
              <div class="evp-brand-lockup">
                <img class="evp-brand-mark" src="${origin}/brand/athelitpro-mark.png?v=2" alt="Athelitpro" />
                <img class="evp-brand-word" src="${origin}/brand/athelitpro-wordmark.png" alt="Athelitpro" />
              </div>
              <span class="evp-tagline-pill">BE FEARLESS</span>
            </div>
            <div>
              <div class="evp-sheet-title-row">
                <span class="evp-sheet-title">Order Sheet</span>
                <span class="evp-event-pill">EVENT · ${teams.length} TEAMS</span>
              </div>
              <table class="evp-meta-table">
                <tbody>
                  <tr>
                    <td class="evp-meta-label">Label</td>
                    <td class="evp-meta-val">${escapeHtml(specs.label || '')}</td>
                    <td class="evp-meta-label">Order No.</td>
                    <td class="evp-meta-val">${escapeHtml(order.id || '')}</td>
                  </tr>
                  <tr>
                    <td class="evp-meta-label">Designer</td>
                    <td class="evp-meta-val">${escapeHtml(order.designer || '')}</td>
                    <td class="evp-meta-label">Bill No.</td>
                    <td class="evp-meta-val">${escapeHtml(order.billNo || '')}</td>
                  </tr>
                  <tr>
                    <td class="evp-meta-label">Party Bk. Date</td>
                    <td class="evp-meta-val">${escapeHtml(formatDisplayDate(order.partyBookingDate || order.createdAt))}</td>
                    <td class="evp-meta-label">Delivery Date</td>
                    <td class="evp-meta-val">${escapeHtml(formatDisplayDate(order.dueDate))}</td>
                  </tr>
                  <tr>
                    <td class="evp-meta-label">Party Bk. Time</td>
                    <td class="evp-meta-val">${escapeHtml(specs.partyTime || '')}</td>
                    <td class="evp-meta-label">Our Src</td>
                    <td class="evp-meta-val">${escapeHtml(specs.ourSrc || '')}</td>
                  </tr>
                  <tr>
                    <td class="evp-meta-label">Order Place By</td>
                    <td class="evp-meta-val">${escapeHtml(order.orderPlacedBy || '')}</td>
                    <td class="evp-meta-label">Cutting Master</td>
                    <td class="evp-meta-val">${escapeHtml(order.cuttingMaster || '')}</td>
                  </tr>
                  <tr>
                    <td class="evp-meta-label">Factory Bk. Date</td>
                    <td class="evp-meta-val">${escapeHtml(formatDisplayDate(order.factoryBookingDate || order.createdAt))}</td>
                    <td class="evp-meta-label">Factory Bk. Time</td>
                    <td class="evp-meta-val">${escapeHtml(specs.factoryTime || '')}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
          <div class="evp-name-bar">
            <span class="evp-name-bar__label">NAME</span>
            <span class="evp-name-bar__value">
              <span>${escapeHtml(order.customerName || '')}</span>
              <span class="evp-name-bar__sub">${escapeHtml(order.title || '')}</span>
            </span>
          </div>
          <div class="evp-spec-grid">
            ${['fabric', 'collar', 'sleeve', 'bottom', 'front', 'back', 'packing', 'button']
              .map((k) => {
                const labelMap = {
                  fabric: 'FABRIC',
                  collar: 'COLLAR',
                  sleeve: 'SLEEVE',
                  bottom: 'BOTTOM',
                  front: 'FRONT',
                  back: 'BACK SIDE',
                  packing: 'PACKING',
                  button: 'BUTTON',
                };
                return `<div class="evp-spec-pill"><span class="evp-spec-pill__label">${labelMap[k]}</span><span class="evp-spec-pill__val">${escapeHtml(specs[k] || '')}</span></div>`;
              })
              .join('')}
          </div>
        `
        : `
          <div class="evp-header-compact">
            <div class="evp-header-compact__brand">
              <img style="height:22px;width:auto" src="${origin}/brand/athelitpro-mark.png?v=2" alt="Athelitpro" />
              <img style="height:13px;width:auto" src="${origin}/brand/athelitpro-wordmark.png" alt="Athelitpro" />
              <span class="evp-tagline-pill" style="font-size:6.8px;padding:2px 9px">BE FEARLESS</span>
            </div>
            <div class="evp-header-compact__meta">
              <span>Order No. <strong>${escapeHtml(order.id || '')}</strong></span>
              <span>Bill <strong>${escapeHtml(order.billNo || '—')}</strong></span>
              <span>Party <strong>${escapeHtml(order.customerName || '')}</strong></span>
              <span>Delivery <strong>${escapeHtml(formatDisplayDate(order.dueDate))}</strong></span>
            </div>
          </div>
          ${
            isBottomWear
              ? `<div class="evp-spec-grid evp-spec-grid--compact">
                  <div class="evp-spec-pill"><span class="evp-spec-pill__label evp-spec-pill__label--wide">TRACK / SHORTS FABRIC</span><span class="evp-spec-pill__val">${escapeHtml(specs.trackFabric1 || '')}</span></div>
                  <div class="evp-spec-pill"><span class="evp-spec-pill__label evp-spec-pill__label--wide">ZIPPER / BUTTON</span><span class="evp-spec-pill__val">${escapeHtml(specs.zipperButton || specs.button || '')}</span></div>
                </div>`
              : ''
          }
        `;

      const rowsHtml = page.rows
        .map(({ team, originalIdx, sizeGrid, qty }) => {
          const photoUrl = safeMediaUrl(team?.photo?.url);
          const photoHtml = photoUrl
            ? `<div class="evp-photo-box evp-photo-box--has-img evp-photo-box--readonly"><img class="evp-photo-box__img" src="${escapeHtml(photoUrl)}" alt="${escapeHtml(team.name)}" /></div>`
            : `<div class="evp-photo-box evp-photo-box--empty evp-photo-box--readonly"></div>`;

          return `
            <div class="evp-team-row">
              <div class="evp-team-row__head">
                <div class="evp-team-row__title-wrap">
                  <span class="evp-team-idx">T${originalIdx + 1}</span>
                  <span class="evp-team-name">${escapeHtml(team.name)}</span>
                </div>
                <span class="evp-team-qty-badge">${qty} pcs</span>
              </div>
              <div class="evp-team-row__body">
                ${photoHtml}
                <div>${renderSizeTableHtml(sizeGrid, sizes, page.productType)}</div>
              </div>
            </div>
          `;
        })
        .join('');

      const sectionTotalHtml = page.isLastOfSection
        ? `
          <div class="evp-section-total">
            <div class="evp-section-total__bar">
              <span>${escapeHtml(page.sectionLabel)} Total (${page.sectionTeamCount} Teams)</span>
              <span>${page.sectionTotalQty.toLocaleString()} pcs</span>
            </div>
            ${renderSizeTableHtml(page.aggSizeGrid, sizes, page.productType, 'TOTAL')}
          </div>
        `
        : '';

      const grandSummaryHtml = page.isLastOverall
        ? `
          <div class="evp-grand-summary">
            <table class="evp-summary-table">
              <thead>
                <tr>
                  <th>Event Garment Summary</th>
                  <th style="text-align:right">Teams</th>
                  <th style="text-align:right">Pieces</th>
                </tr>
              </thead>
              <tbody>
                ${sectionSummaries
                  .map(
                    (s) => `
                  <tr>
                    <td>${escapeHtml(s.label)}</td>
                    <td class="evp-num">${s.teamCount}</td>
                    <td class="evp-num">${s.totalQty.toLocaleString()}</td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
            <div class="evp-total-box">
              <div class="evp-total-box__head">TOTAL</div>
              <div class="evp-total-box__num">
                ${grandTotalQty.toLocaleString()}
                <span class="evp-total-box__sub">${teams.length} Teams · Event Total</span>
              </div>
            </div>
          </div>
        `
        : '';

      return `
        <section class="evp-page" style="${pageIdx < totalPages - 1 ? 'page-break-after:always;break-after:page;' : ''}">
          <div class="evp-top-bar">
            <span class="evp-top-bar__blue"></span>
            <span class="evp-top-bar__navy"></span>
          </div>
          ${headerHtml}
          <div class="evp-section-bar">
            <span>${escapeHtml(page.sectionLabel)}${page.sectionTotalParts > 1 ? ` — Part ${page.sectionPart} of ${page.sectionTotalParts}` : ''}</span>
            <span class="evp-section-bar__meta">${page.rows.length} of ${page.sectionTeamCount} Teams · ${page.sectionTotalQty.toLocaleString()} pcs section total</span>
          </div>
          <div class="evp-teams-list">
            ${rowsHtml}
          </div>
          ${sectionTotalHtml}
          ${grandSummaryHtml}
          <div class="evp-page-footer">
            <span>Athelitpro · Event Order Sheet · Order No. ${escapeHtml(order.id || '')}</span>
            <span>Page ${pageIdx + 1} of ${totalPages}</span>
          </div>
        </section>
      `;
    })
    .join('');

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <base href="${origin}/" />
  <title>Athelitpro Event Order Sheet - ${escapeHtml(order.id || '')}</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    html, body { margin: 0; padding: 0; background: #fff; }
    * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; box-sizing: border-box; }
    .evp-page { width: 210mm; height: 296.8mm; padding: 3.5mm 5mm; display: flex; flex-direction: column; gap: 4.5px; font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; color: #0b162c; background: #fff; overflow: hidden; }
    .evp-top-bar { display: flex; width: 100%; height: 5px; flex-shrink: 0; }
    .evp-top-bar__blue { width: 22%; background: #1668e3; }
    .evp-top-bar__navy { width: 78%; background: #0b162c; }
    .evp-header { display: grid; grid-template-columns: 205px 1fr; gap: 12px; align-items: start; flex-shrink: 0; }
    .evp-brand { display: flex; flex-direction: column; align-items: center; padding-top: 6px; gap: 6px; }
    .evp-brand-lockup { display: flex; align-items: center; gap: 6px; }
    .evp-brand-mark { height: 34px; width: auto; object-fit: contain; }
    .evp-brand-word { height: 21px; width: auto; object-fit: contain; }
    .evp-tagline-pill { display: inline-block; background: #0b162c; color: #fff; font-size: 8.5px; font-weight: 800; letter-spacing: 0.14em; padding: 3px 20px; border-radius: 999px; }
    .evp-sheet-title-row { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 3px; }
    .evp-sheet-title { font-size: 16px; font-weight: 800; }
    .evp-event-pill { background: #eef4ff; color: #0b4db8; border: 1px solid #bfdbfe; font-size: 9px; font-weight: 800; padding: 1px 8px; border-radius: 999px; text-transform: uppercase; }
    .evp-meta-table { width: 100%; border-collapse: collapse; border: 1.4px solid #0b162c; font-size: 9.5px; table-layout: fixed; }
    .evp-meta-table td { border: 1px solid #0b162c; padding: 2px 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .evp-meta-label { font-weight: 700; background: #f8fafc; width: 17%; }
    .evp-meta-val { font-weight: 800; color: #0b4db8; width: 33%; }
    .evp-header-compact { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 5px 10px; border: 1.3px solid #0b162c; border-radius: 4px; background: #f8fafc; flex-shrink: 0; }
    .evp-header-compact__brand { display: flex; align-items: center; gap: 6px; }
    .evp-header-compact__meta { display: flex; align-items: center; gap: 12px; font-size: 9.5px; }
    .evp-header-compact__meta strong { color: #0b4db8; font-weight: 800; }
    .evp-name-bar { display: flex; align-items: stretch; border: 1.4px solid #0b162c; border-radius: 999px; overflow: hidden; height: 22px; flex-shrink: 0; }
    .evp-name-bar__label { background: #0b162c; color: #fff; font-size: 9.5px; font-weight: 800; padding: 0 14px; display: flex; align-items: center; }
    .evp-name-bar__value { flex: 1; display: flex; align-items: center; justify-content: space-between; padding: 0 12px; font-size: 11px; font-weight: 800; color: #0b4db8; }
    .evp-name-bar__sub { font-size: 9.5px; font-weight: 600; color: #475569; margin-left: 10px; }
    .evp-spec-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px 8px; flex-shrink: 0; }
    .evp-spec-grid--compact { grid-template-columns: repeat(2, 1fr); }
    .evp-spec-pill { display: flex; align-items: stretch; border: 1.2px solid #0b162c; border-radius: 999px; overflow: hidden; height: 19px; }
    .evp-spec-pill__label { background: #0b162c; color: #fff; font-size: 7.8px; font-weight: 800; padding: 0 8px; display: flex; align-items: center; min-width: 68px; justify-content: center; flex-shrink: 0; }
    .evp-spec-pill__label--wide { min-width: 118px; }
    .evp-spec-pill__val { flex: 1; padding: 0 8px; font-size: 9px; font-weight: 700; color: #0b4db8; display: flex; align-items: center; background: #f8fafc; }
    .evp-section-bar { display: flex; align-items: center; justify-content: space-between; background: #0b162c; color: #fff; border-radius: 4px; padding: 4px 12px; font-size: 10.5px; font-weight: 800; text-transform: uppercase; flex-shrink: 0; }
    .evp-section-bar__meta { font-size: 9.5px; font-weight: 700; color: #bfdbfe; }
    .evp-teams-list { display: flex; flex-direction: column; gap: 4.5px; flex: 1; min-height: 0; }
    .evp-team-row { border: 1.3px solid #0b162c; border-radius: 5px; overflow: hidden; flex-shrink: 0; }
    .evp-team-row__head { display: flex; align-items: center; justify-content: space-between; background: #eef4ff; border-bottom: 1px solid #0b162c; padding: 2px 8px; }
    .evp-team-row__title-wrap { display: flex; align-items: center; gap: 6px; }
    .evp-team-idx { background: #0b162c; color: #fff; font-size: 8.5px; font-weight: 800; border-radius: 3px; padding: 1px 5px; }
    .evp-team-name { font-size: 10.5px; font-weight: 800; }
    .evp-team-qty-badge { font-size: 9.5px; font-weight: 800; color: #0b4db8; }
    .evp-team-row__body { display: grid; grid-template-columns: 116px 1fr; gap: 7px; padding: 3.5px 6px; align-items: center; }
    .evp-photo-box { width: 116px; height: 62px; border: 1px solid #cbd5e1; border-radius: 4px; display: flex; align-items: center; justify-content: center; overflow: hidden; padding: 2px; }
    .evp-photo-box--empty { border: none; visibility: hidden; }
    .evp-photo-box__img { width: 100%; height: 100%; object-fit: contain; display: block; }
    .evp-size-table { width: 100%; border-collapse: collapse; border: 1.3px solid #0b162c; table-layout: fixed; font-size: 8.4px; }
    .evp-size-table th { background: #0b162c; color: #fff; font-weight: 800; text-align: center; padding: 2px 1px; border: 0.8px solid #1e293b; font-size: 7.8px; }
    .evp-size-table th.evp-col-label { width: 48px; text-align: left; padding-left: 5px; }
    .evp-size-table th.evp-col-total { width: 36px; }
    .evp-size-table td { border: 0.9px solid #94a3b8; text-align: center; padding: 2px 1px; font-weight: 800; color: #0b4db8; height: 15px; }
    .evp-size-table td.evp-row-label { background: #f1f5f9; color: #0b162c; text-align: left; padding-left: 5px; font-size: 7.7px; }
    .evp-size-table tr.evp-row-total td { background: #eef4ff; border-top: 1.2px solid #0b162c; color: #0b162c; }
    .evp-size-table tr.evp-row-total td.evp-grand-cell { color: #0b4db8; font-size: 9.2px; }
    .evp-section-total { border: 1.4px solid #0b162c; border-radius: 5px; overflow: hidden; flex-shrink: 0; }
    .evp-section-total__bar { background: #0b162c; color: #fff; font-size: 9px; font-weight: 800; padding: 2.5px 10px; display: flex; justify-content: space-between; text-transform: uppercase; }
    .evp-grand-summary { display: grid; grid-template-columns: 1fr 160px; gap: 10px; align-items: stretch; flex-shrink: 0; margin-top: 6px; }
    .evp-summary-table { width: 100%; border-collapse: collapse; border: 1.4px solid #0b162c; font-size: 9.5px; }
    .evp-summary-table th { background: #0b162c; color: #fff; font-weight: 800; padding: 3px 8px; text-align: left; font-size: 8.5px; text-transform: uppercase; }
    .evp-summary-table td { border: 1px solid #cbd5e1; padding: 3px 8px; font-weight: 700; }
    .evp-summary-table td.evp-num { text-align: right; color: #0b4db8; font-weight: 800; }
    .evp-total-box { border: 1.6px solid #0b162c; border-radius: 6px; overflow: hidden; display: flex; flex-direction: column; }
    .evp-total-box__head { background: #0b162c; color: #fff; text-align: center; font-size: 10px; font-weight: 800; padding: 4px 8px; letter-spacing: 0.08em; }
    .evp-total-box__num { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; color: #0b4db8; font-size: 26px; font-weight: 800; padding: 6px 4px; }
    .evp-total-box__sub { font-size: 8.5px; font-weight: 700; color: #475569; margin-top: 3px; }
    .evp-page-footer { display: flex; justify-content: space-between; border-top: 1px solid #cbd5e1; padding-top: 4px; font-size: 8px; color: #64748b; font-weight: 600; margin-top: auto; flex-shrink: 0; }
  </style>
</head>
<body>
  ${pagesHtml}
</body>
</html>`;
}

export function EventOrderSheetPreview({
  order,
  garmentSizes = GARMENT_SIZES,
  canEdit = false,
  canUploadPhotos = false,
  onUpdateOrder,
}) {
  const containerRef = useRef(null);
  const fileInputRef = useRef(null);
  const activeTeamIdRef = useRef(null);

  const [scale, setScale] = useState(0.78);
  const [showEditor, setShowEditor] = useState(false);
  const [specsDraft, setSpecsDraft] = useState(() => ({ ...(order?.orderSpecs || {}) }));
  const [teamsDraft, setTeamsDraft] = useState(() =>
    Array.isArray(order?.teams) ? order.teams.map((t) => ({ ...t })) : []
  );
  const [savingDraft, setSavingDraft] = useState(false);
  const [uploadingTeamId, setUploadingTeamId] = useState(null);
  const [uploadPct, setUploadPct] = useState(0);
  const [printing, setPrinting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    setSpecsDraft({ ...(order?.orderSpecs || {}) });
    setTeamsDraft(Array.isArray(order?.teams) ? order.teams.map((t) => ({ ...t })) : []);
    setError('');
    setSuccessMsg('');
  }, [order?.id, order?.teams, order?.orderSpecs]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const updateScale = () => {
      const avail = Math.max(280, el.clientWidth - 28);
      setScale(Math.min(1, avail / A4_WIDTH_PX));
    };
    updateScale();
    const ro = new ResizeObserver(updateScale);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const canEditDetails = Boolean(canEdit && typeof onUpdateOrder === 'function' && order?.id);
  const canManagePhotos = Boolean(
    (canEdit || canUploadPhotos) && typeof onUpdateOrder === 'function' && order?.id
  );

  const hasUnsavedChanges = useMemo(() => {
    const baseSpecs = order?.orderSpecs || {};
    const specsChanged = [...SPEC_HEADER_FIELDS, ...SPEC_PILL_FIELDS].some(
      (f) => String(specsDraft[f.key] || '') !== String(baseSpecs[f.key] || '')
    );
    if (specsChanged) return true;
    const baseTeams = order?.teams || [];
    return teamsDraft.some(
      (t, idx) => String(t?.name || '') !== String(baseTeams[idx]?.name || '')
    );
  }, [specsDraft, teamsDraft, order?.orderSpecs, order?.teams]);

  const { pages, sectionSummaries, grandTotalQty } = useMemo(
    () => buildEventPages(teamsDraft, garmentSizes),
    [teamsDraft, garmentSizes]
  );

  const triggerPhotoPicker = (teamId) => {
    if (!canManagePhotos || uploadingTeamId) return;
    activeTeamIdRef.current = teamId;
    setError('');
    fileInputRef.current?.click();
  };

  const handlePhotoFileSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const teamId = activeTeamIdRef.current;
    if (!file || !teamId || !canManagePhotos) return;

    const validationErr = validateMediaFile(file, 'image');
    if (validationErr) {
      setError(validationErr);
      return;
    }

    setError('');
    setSuccessMsg('');
    setUploadingTeamId(teamId);
    setUploadPct(0);
    let uploadedMeta = null;
    try {
      uploadedMeta = await uploadOrderImage(order.id, file, (pct) => setUploadPct(pct));
      // Send clean saved team metadata + ONLY the changed photo so media_upload staff succeed
      const baseTeams = Array.isArray(order?.teams) ? order.teams : teamsDraft;
      const nextTeams = baseTeams.map((t) => ({
        id: t.id,
        name: t.name,
        productTypes: t.productTypes || [],
        garmentItems: t.garmentItems || [],
        photo: t.id === teamId ? uploadedMeta : t.photo || null,
      }));
      await onUpdateOrder(order.id, { teams: nextTeams });
      setTeamsDraft((prev) =>
        prev.map((t) => (t.id === teamId ? { ...t, photo: uploadedMeta } : t))
      );
      setSuccessMsg('Team photo saved.');
    } catch (err) {
      if (uploadedMeta?.storagePath) {
        deleteStorageObjectBestEffort(uploadedMeta.storagePath);
      }
      setError(extractFirebaseErrorMessage(err, 'Unable to upload team photo.'));
    } finally {
      setUploadingTeamId(null);
      setUploadPct(0);
    }
  };

  const handleRemoveTeamPhoto = async (teamId) => {
    if (!canManagePhotos || uploadingTeamId) return;
    setError('');
    setSuccessMsg('');
    setUploadingTeamId(teamId);
    try {
      const baseTeams = Array.isArray(order?.teams) ? order.teams : teamsDraft;
      const nextTeams = baseTeams.map((t) => ({
        id: t.id,
        name: t.name,
        productTypes: t.productTypes || [],
        garmentItems: t.garmentItems || [],
        photo: t.id === teamId ? null : t.photo || null,
      }));
      await onUpdateOrder(order.id, { teams: nextTeams });
      setTeamsDraft((prev) =>
        prev.map((t) => (t.id === teamId ? { ...t, photo: null } : t))
      );
      setSuccessMsg('Team photo removed.');
    } catch (err) {
      setError(extractFirebaseErrorMessage(err, 'Unable to remove team photo.'));
    } finally {
      setUploadingTeamId(null);
    }
  };

  const handleSaveChanges = async () => {
    if (!canEditDetails || savingDraft) return;
    setError('');
    setSuccessMsg('');

    const emptyTeam = teamsDraft.find((t) => !String(t?.name || '').trim());
    if (emptyTeam) {
      setError('Team names cannot be empty.');
      return;
    }

    setSavingDraft(true);
    try {
      const cleanSpecs = {};
      [...SPEC_HEADER_FIELDS, ...SPEC_PILL_FIELDS].forEach((f) => {
        cleanSpecs[f.key] = String(specsDraft[f.key] || '').trim();
      });
      const baseTeams = Array.isArray(order?.teams) ? order.teams : teamsDraft;
      const nextTeams = teamsDraft.map((t, idx) => ({
        id: t.id,
        name: String(t.name || '').trim(),
        productTypes: t.productTypes || [],
        garmentItems: t.garmentItems || [],
        photo: baseTeams[idx]?.photo || t.photo || null,
      }));
      await onUpdateOrder(order.id, {
        orderSpecs: cleanSpecs,
        teams: nextTeams,
      });
      setSuccessMsg('Event Order Sheet specs and team names saved.');
    } catch (err) {
      setError(extractFirebaseErrorMessage(err, 'Unable to save Event Order Sheet changes.'));
    } finally {
      setSavingDraft(false);
    }
  };

  const handleResetDraft = () => {
    setSpecsDraft({ ...(order?.orderSpecs || {}) });
    setTeamsDraft(Array.isArray(order?.teams) ? order.teams.map((t) => ({ ...t })) : []);
    setError('');
  };

  const handlePrint = async () => {
    if (printing || pages.length === 0) return;
    setPrinting(true);
    setError('');
    try {
      const html = buildPrintableHtml({
        order,
        teams: teamsDraft,
        specs: specsDraft,
        sizes: garmentSizes,
        pages,
        sectionSummaries,
        grandTotalQty,
      });
      const iframe = document.createElement('iframe');
      iframe.setAttribute('aria-hidden', 'true');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      document.body.appendChild(iframe);

      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      if (!doc) {
        iframe.remove();
        throw new Error('Could not prepare print preview.');
      }
      doc.open();
      doc.write(html);
      doc.close();

      // Wait for all brand & team images to load before opening print dialog
      const imgs = Array.from(doc.querySelectorAll('img'));
      await Promise.all(
        imgs.map(
          (img) =>
            new Promise((resolve) => {
              if (img.complete) return resolve();
              const timer = window.setTimeout(resolve, 4000);
              img.addEventListener('load', () => {
                window.clearTimeout(timer);
                resolve();
              });
              img.addEventListener('error', () => {
                window.clearTimeout(timer);
                resolve();
              });
            })
        )
      );

      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      window.setTimeout(() => iframe.remove(), 1500);
    } catch (err) {
      setError(extractFirebaseErrorMessage(err, 'Unable to print Event Order Sheet.'));
    } finally {
      setPrinting(false);
    }
  };

  const renderSizeTableReact = (sizeGrid, productType, grandLabel = 'Total') => {
    const { row1, row2 } = getRowLabels(productType);
    const r1Total = sumRow(sizeGrid?.half, garmentSizes);
    const r2Total = sumRow(sizeGrid?.full, garmentSizes);
    const grand = r1Total + r2Total;
    return (
      <table className="evp-size-table">
        <thead>
          <tr>
            <th className="evp-col-label">Size</th>
            {garmentSizes.map((sz) => (
              <th key={sz}>{sz}</th>
            ))}
            <th className="evp-col-total">Total</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="evp-row-label">{row1}</td>
            {garmentSizes.map((sz) => {
              const v = Number(sizeGrid?.half?.[sz]) || 0;
              return <td key={sz}>{v > 0 ? v : ''}</td>;
            })}
            <td>{r1Total > 0 ? r1Total : ''}</td>
          </tr>
          <tr>
            <td className="evp-row-label">{row2}</td>
            {garmentSizes.map((sz) => {
              const v = Number(sizeGrid?.full?.[sz]) || 0;
              return <td key={sz}>{v > 0 ? v : ''}</td>;
            })}
            <td>{r2Total > 0 ? r2Total : ''}</td>
          </tr>
          <tr className="evp-row-total">
            <td className="evp-row-label">{grandLabel}</td>
            {garmentSizes.map((sz) => {
              const v = (Number(sizeGrid?.half?.[sz]) || 0) + (Number(sizeGrid?.full?.[sz]) || 0);
              return <td key={sz}>{v > 0 ? v : ''}</td>;
            })}
            <td className="evp-grand-cell">{grand}</td>
          </tr>
        </tbody>
      </table>
    );
  };

  return (
    <div className="crm-stack" style={{ gap: 12 }}>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        onChange={handlePhotoFileSelected}
      />

      {/* Toolbar */}
      <div className="evp-toolbar evp-no-print">
        <div>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--color-ink-primary)' }}>
            Athelitpro Event Order Sheet ({pages.length} {pages.length === 1 ? 'Page' : 'Pages'})
          </div>
          <div style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>
            {sectionSummaries.map((s) => `${s.label}: ${s.teamCount}T/${s.totalQty}pcs`).join(' · ') || 'No quantities yet'} · Empty sections &amp; teams skipped automatically.
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {canEditDetails && (
            <Button
              type="button"
              variant={showEditor ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => setShowEditor((prev) => !prev)}
            >
              <Pencil size={14} />
              <span>{showEditor ? 'Hide Spec Editor' : 'Fill / Edit Specs'}</span>
            </Button>
          )}
          {canEditDetails && hasUnsavedChanges && (
            <>
              <Button type="button" variant="ghost" size="sm" onClick={handleResetDraft} disabled={savingDraft}>
                <RotateCcw size={13} />
                <span>Revert</span>
              </Button>
              <Button
                type="button"
                variant="success"
                size="sm"
                loading={savingDraft}
                onClick={handleSaveChanges}
              >
                <Save size={14} />
                <span>Save Sheet Changes</span>
              </Button>
            </>
          )}
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={pages.length === 0 || printing || Boolean(uploadingTeamId)}
            onClick={handlePrint}
          >
            {printing ? <Loader2 size={15} className="animate-spin" /> : <Printer size={15} />}
            <span>{printing ? 'Preparing Print...' : `Print ${pages.length} ${pages.length === 1 ? 'Page' : 'Pages'}`}</span>
          </Button>
        </div>
      </div>

      {error && (
        <div className="ui-alert ui-alert--error" role="alert">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="ui-alert ui-alert--success" role="status">
          {successMsg}
        </div>
      )}

      {showEditor && canEditDetails && (
        <div className="evp-editor-panel evp-no-print">
          <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--color-ink-primary)' }}>
            Order Sheet Specifications (saved to this event order)
          </div>
          <div className="evp-editor-grid">
            {[...SPEC_HEADER_FIELDS, ...SPEC_PILL_FIELDS].map((f) => (
              <Input
                key={f.key}
                id={`evp-spec-${f.key}`}
                size="sm"
                label={f.label}
                placeholder={f.placeholder || 'Optional'}
                value={specsDraft[f.key] ?? ''}
                onChange={(e) =>
                  setSpecsDraft((prev) => ({ ...prev, [f.key]: e.target.value }))
                }
              />
            ))}
          </div>
          <div style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>
            Tip: You can also edit team names directly on the preview below, then click <strong>Save Sheet Changes</strong>.
          </div>
        </div>
      )}

      {/* Multi-page Preview */}
      <div ref={containerRef} className="evp-viewport">
        {pages.length === 0 ? (
          <div style={{ padding: 36, textAlign: 'center', color: 'var(--color-ink-secondary)', fontSize: 13.5 }}>
            No garment quantities recorded across teams yet. Add team sizes to generate the Event Order Sheet.
          </div>
        ) : (
          pages.map((page, pageIdx) => {
            const isBottomWear = page.productType === 'Tracks' || page.productType === 'Shorts';
            return (
              <div
                key={`${page.productType}-${page.sectionPart}`}
                className="evp-page-scaler"
                style={{
                  width: Math.round(A4_WIDTH_PX * scale),
                  height: Math.round(A4_HEIGHT_PX * scale),
                }}
              >
                <div
                  className="evp-page"
                  style={{
                    transform: `scale(${scale})`,
                    transformOrigin: 'top left',
                  }}
                >
                  <div className="evp-top-bar">
                    <span className="evp-top-bar__blue" />
                    <span className="evp-top-bar__navy" />
                  </div>

                  {page.isFirstOverall ? (
                    <>
                      <div className="evp-header">
                        <div className="evp-brand">
                          <div className="evp-brand-lockup">
                            <img
                              className="evp-brand-mark"
                              src="/brand/athelitpro-mark.png?v=2"
                              alt="Athelitpro"
                            />
                            <img
                              className="evp-brand-word"
                              src="/brand/athelitpro-wordmark.png"
                              alt="Athelitpro"
                            />
                          </div>
                          <span className="evp-tagline-pill">BE FEARLESS</span>
                        </div>

                        <div>
                          <div className="evp-sheet-title-row">
                            <span className="evp-sheet-title">Order Sheet</span>
                            <span className="evp-event-pill">
                              EVENT · {teamsDraft.length} {teamsDraft.length === 1 ? 'TEAM' : 'TEAMS'}
                            </span>
                          </div>
                          <table className="evp-meta-table">
                            <tbody>
                              <tr>
                                <td className="evp-meta-label">Label</td>
                                <td className="evp-meta-val">{specsDraft.label || ''}</td>
                                <td className="evp-meta-label">Order No.</td>
                                <td className="evp-meta-val">{order.id || ''}</td>
                              </tr>
                              <tr>
                                <td className="evp-meta-label">Designer</td>
                                <td className="evp-meta-val">{order.designer || ''}</td>
                                <td className="evp-meta-label">Bill No.</td>
                                <td className="evp-meta-val">{order.billNo || ''}</td>
                              </tr>
                              <tr>
                                <td className="evp-meta-label">Party Bk. Date</td>
                                <td className="evp-meta-val">
                                  {formatDisplayDate(order.partyBookingDate || order.createdAt)}
                                </td>
                                <td className="evp-meta-label">Delivery Date</td>
                                <td className="evp-meta-val">{formatDisplayDate(order.dueDate)}</td>
                              </tr>
                              <tr>
                                <td className="evp-meta-label">Party Bk. Time</td>
                                <td className="evp-meta-val">{specsDraft.partyTime || ''}</td>
                                <td className="evp-meta-label">Our Src</td>
                                <td className="evp-meta-val">{specsDraft.ourSrc || ''}</td>
                              </tr>
                              <tr>
                                <td className="evp-meta-label">Order Place By</td>
                                <td className="evp-meta-val">{order.orderPlacedBy || ''}</td>
                                <td className="evp-meta-label">Cutting Master</td>
                                <td className="evp-meta-val">{order.cuttingMaster || ''}</td>
                              </tr>
                              <tr>
                                <td className="evp-meta-label">Factory Bk. Date</td>
                                <td className="evp-meta-val">
                                  {formatDisplayDate(order.factoryBookingDate || order.createdAt)}
                                </td>
                                <td className="evp-meta-label">Factory Bk. Time</td>
                                <td className="evp-meta-val">{specsDraft.factoryTime || ''}</td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </div>

                      <div className="evp-name-bar">
                        <span className="evp-name-bar__label">NAME</span>
                        <span className="evp-name-bar__value">
                          <span>{order.customerName || ''}</span>
                          <span className="evp-name-bar__sub">{order.title || ''}</span>
                        </span>
                      </div>

                      <div className="evp-spec-grid">
                        {[
                          ['fabric', 'FABRIC'],
                          ['collar', 'COLLAR'],
                          ['sleeve', 'SLEEVE'],
                          ['bottom', 'BOTTOM'],
                          ['front', 'FRONT'],
                          ['back', 'BACK SIDE'],
                          ['packing', 'PACKING'],
                          ['button', 'BUTTON'],
                        ].map(([key, label]) => (
                          <div key={key} className="evp-spec-pill">
                            <span className="evp-spec-pill__label">{label}</span>
                            <span className="evp-spec-pill__val">{specsDraft[key] || ''}</span>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="evp-header-compact">
                        <div className="evp-header-compact__brand">
                          <img
                            style={{ height: 22, width: 'auto' }}
                            src="/brand/athelitpro-mark.png?v=2"
                            alt="Athelitpro"
                          />
                          <img
                            style={{ height: 13, width: 'auto' }}
                            src="/brand/athelitpro-wordmark.png"
                            alt="Athelitpro"
                          />
                          <span
                            className="evp-tagline-pill"
                            style={{ fontSize: 6.8, padding: '2px 9px' }}
                          >
                            BE FEARLESS
                          </span>
                        </div>
                        <div className="evp-header-compact__meta">
                          <span>
                            Order No. <strong>{order.id}</strong>
                          </span>
                          <span>
                            Bill <strong>{order.billNo || '—'}</strong>
                          </span>
                          <span>
                            Party <strong>{order.customerName}</strong>
                          </span>
                          <span>
                            Delivery <strong>{formatDisplayDate(order.dueDate)}</strong>
                          </span>
                        </div>
                      </div>
                      {isBottomWear && (
                        <div className="evp-spec-grid evp-spec-grid--compact">
                          <div className="evp-spec-pill">
                            <span className="evp-spec-pill__label evp-spec-pill__label--wide">
                              TRACK / SHORTS FABRIC
                            </span>
                            <span className="evp-spec-pill__val">
                              {specsDraft.trackFabric1 || ''}
                            </span>
                          </div>
                          <div className="evp-spec-pill">
                            <span className="evp-spec-pill__label evp-spec-pill__label--wide">
                              ZIPPER / BUTTON
                            </span>
                            <span className="evp-spec-pill__val">
                              {specsDraft.zipperButton || specsDraft.button || ''}
                            </span>
                          </div>
                        </div>
                      )}
                    </>
                  )}

                  {/* Section Banner */}
                  <div className="evp-section-bar">
                    <span>
                      {page.sectionLabel}
                      {page.sectionTotalParts > 1
                        ? ` — Part ${page.sectionPart} of ${page.sectionTotalParts}`
                        : ''}
                    </span>
                    <span className="evp-section-bar__meta">
                      {page.rows.length} of {page.sectionTeamCount} Teams ·{' '}
                      {page.sectionTotalQty.toLocaleString()} pcs section total
                    </span>
                  </div>

                  {/* Team Rows (max 6 per page) */}
                  <div className="evp-teams-list">
                    {page.rows.map(({ team, originalIdx, sizeGrid, qty }) => {
                      const photoUrl = safeMediaUrl(team?.photo?.url);
                      const isUploadingThis = uploadingTeamId === team.id;
                      return (
                        <div key={`${page.productType}-${team.id}`} className="evp-team-row">
                          <div className="evp-team-row__head">
                            <div className="evp-team-row__title-wrap">
                              <span className="evp-team-idx">T{originalIdx + 1}</span>
                              {canEditDetails ? (
                                <input
                                  type="text"
                                  className="evp-team-name-input"
                                  value={team.name}
                                  maxLength={100}
                                  aria-label={`Team ${originalIdx + 1} name`}
                                  onChange={(e) => {
                                    const nextName = e.target.value;
                                    setTeamsDraft((prev) =>
                                      prev.map((t) =>
                                        t.id === team.id ? { ...t, name: nextName } : t
                                      )
                                    );
                                  }}
                                />
                              ) : (
                                <span className="evp-team-name">{team.name}</span>
                              )}
                            </div>
                            <span className="evp-team-qty-badge">{qty} pcs</span>
                          </div>

                          <div className="evp-team-row__body">
                            {photoUrl ? (
                              <div
                                className={`evp-photo-box evp-photo-box--has-img ${
                                  !canManagePhotos ? 'evp-photo-box--readonly' : ''
                                }`}
                                onClick={() => triggerPhotoPicker(team.id)}
                                title={canManagePhotos ? 'Click to replace team photo' : team.name}
                              >
                                <img
                                  className="evp-photo-box__img"
                                  src={photoUrl}
                                  alt={team.name}
                                />
                                {canManagePhotos && (
                                  <button
                                    type="button"
                                    className="evp-photo-remove"
                                    aria-label={`Remove photo for ${team.name}`}
                                    disabled={Boolean(uploadingTeamId)}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleRemoveTeamPhoto(team.id);
                                    }}
                                  >
                                    <X size={11} />
                                  </button>
                                )}
                              </div>
                            ) : (
                              <div
                                className={`evp-photo-box evp-photo-box--empty ${
                                  !canManagePhotos ? 'evp-photo-box--readonly' : ''
                                }`}
                                onClick={() => triggerPhotoPicker(team.id)}
                                role={canManagePhotos ? 'button' : undefined}
                                tabIndex={canManagePhotos ? 0 : undefined}
                                onKeyDown={(e) => {
                                  if (canManagePhotos && (e.key === 'Enter' || e.key === ' ')) {
                                    e.preventDefault();
                                    triggerPhotoPicker(team.id);
                                  }
                                }}
                              >
                                {isUploadingThis ? (
                                  <>
                                    <Loader2 size={16} color="#1668e3" className="animate-spin" />
                                    <span className="evp-photo-box__title">{uploadPct}%</span>
                                  </>
                                ) : canManagePhotos ? (
                                  <>
                                    <ImagePlus size={16} color="#475569" />
                                    <span className="evp-photo-box__title">Upload Photo</span>
                                    <span className="evp-photo-box__hint">
                                      PNG, JPG or WebP
                                      <br />
                                      max 5 MB
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    <Upload size={13} color="#cbd5e1" />
                                    <span className="evp-photo-box__hint">No photo</span>
                                  </>
                                )}
                              </div>
                            )}

                            <div>{renderSizeTableReact(sizeGrid, page.productType)}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Section Total Footer */}
                  {page.isLastOfSection && (
                    <div className="evp-section-total">
                      <div className="evp-section-total__bar">
                        <span>
                          {page.sectionLabel} Total ({page.sectionTeamCount} Teams)
                        </span>
                        <span>{page.sectionTotalQty.toLocaleString()} pcs</span>
                      </div>
                      {renderSizeTableReact(page.aggSizeGrid, page.productType, 'TOTAL')}
                    </div>
                  )}

                  {/* Event Grand Total Summary on Final Page */}
                  {page.isLastOverall && (
                    <div className="evp-grand-summary">
                      <table className="evp-summary-table">
                        <thead>
                          <tr>
                            <th>Event Garment Summary</th>
                            <th style={{ textAlign: 'right' }}>Teams</th>
                            <th style={{ textAlign: 'right' }}>Pieces</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sectionSummaries.map((s) => (
                            <tr key={s.productType}>
                              <td>{s.label}</td>
                              <td className="evp-num">{s.teamCount}</td>
                              <td className="evp-num">{s.totalQty.toLocaleString()}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <div className="evp-total-box">
                        <div className="evp-total-box__head">TOTAL</div>
                        <div className="evp-total-box__num">
                          {grandTotalQty.toLocaleString()}
                          <span className="evp-total-box__sub">
                            {teamsDraft.length} {teamsDraft.length === 1 ? 'Team' : 'Teams'} · Event Total
                          </span>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="evp-page-footer">
                    <span>Athelitpro · Event Order Sheet · Order No. {order.id}</span>
                    <span>
                      Page {pageIdx + 1} of {pages.length}
                    </span>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
