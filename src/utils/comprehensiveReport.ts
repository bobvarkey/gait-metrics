import jsPDF from 'jspdf';
import 'jspdf-autotable';
import { GaitSession, GaitSessionMetrics } from '@/types/gaitSession';
import { Patient } from '@/types/gait';
import { StairClimbMetrics } from './stairDetection';

declare module 'jspdf' {
  interface jsPDF {
    autoTable: (options: any) => jsPDF;
  }
}

interface BalanceTestResult {
  condition: 'eyes-open' | 'eyes-closed';
  swayArea: number;
  swayVelocity: number;
  mlRMS: number;
  apRMS: number;
  pathLength: number;
}

interface RombergResult {
  eyesOpenResult: BalanceTestResult;
  eyesClosedResult: BalanceTestResult;
  rombergRatio: number;
  interpretation: string;
}

interface ComprehensiveReportData {
  patient: Patient;
  sessions: GaitSession[];
  balanceTest?: RombergResult;
  stairMetrics?: StairClimbMetrics;
  generatedAt: Date;
}

const PRIMARY_COLOR: [number, number, number] = [14, 116, 144];
const TEXT_COLOR: [number, number, number] = [30, 41, 59];
const MUTED_COLOR: [number, number, number] = [100, 116, 139];

export function generateComprehensiveReport(data: ComprehensiveReportData): void {
  const { patient, sessions, balanceTest, stairMetrics, generatedAt } = data;
  const doc = new jsPDF();
  let yPos = 0;

  // ========== PAGE 1: Header & Patient Info ==========
  // Header
  doc.setFillColor(...PRIMARY_COLOR);
  doc.rect(0, 0, 210, 40, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(26);
  doc.setFont('helvetica', 'bold');
  doc.text('GaitMetrics', 15, 20);

  doc.setFontSize(12);
  doc.setFont('helvetica', 'normal');
  doc.text('Comprehensive Gait & Balance Analysis Report', 15, 30);

  const reportDate = new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(generatedAt);
  doc.setFontSize(10);
  doc.text(reportDate, 195, 25, { align: 'right' });

  // Patient Info Section
  yPos = 55;
  doc.setTextColor(...TEXT_COLOR);
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('Patient Information', 15, yPos);
  
  doc.setDrawColor(...PRIMARY_COLOR);
  doc.setLineWidth(0.5);
  doc.line(15, yPos + 3, 195, yPos + 3);

  yPos += 12;
  const patientInfo = [
    ['Name:', patient.name],
    ['Age:', `${patient.age} years`],
    ['Height:', `${patient.height} cm`],
    ['Weight:', patient.weight ? `${patient.weight} kg` : 'N/A'],
    ['Risk Level:', patient.riskLevel.charAt(0).toUpperCase() + patient.riskLevel.slice(1)],
  ];

  doc.setFontSize(10);
  patientInfo.forEach(([label, value]) => {
    doc.setTextColor(...MUTED_COLOR);
    doc.setFont('helvetica', 'normal');
    doc.text(label, 15, yPos);
    doc.setTextColor(...TEXT_COLOR);
    doc.setFont('helvetica', 'bold');
    doc.text(value, 50, yPos);
    yPos += 7;
  });

  // ========== Gait Sessions Summary ==========
  yPos += 10;
  doc.setTextColor(...TEXT_COLOR);
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text(`Gait Recording Sessions (${sessions.length} total)`, 15, yPos);
  doc.line(15, yPos + 3, 195, yPos + 3);

  if (sessions.length > 0) {
    const sessionTableData = sessions.slice(0, 10).map(s => {
      const metrics = s.metrics || {};
      const durationNote = s.durationSeconds < 30 ? ' *' : '';
      return [
        new Date(s.timestamp).toLocaleDateString(),
        s.type,
        `${s.durationSeconds}s${durationNote}`,
        s.stepCount.toString(),
        metrics.cadence ? `${metrics.cadence.toFixed(0)}` : '—',
        metrics.walkingSpeed ? `${metrics.walkingSpeed.toFixed(2)}` : '—',
        metrics.walkingAsymmetry ? `${metrics.walkingAsymmetry.toFixed(1)}%` : '—',
      ];
    });

    doc.autoTable({
      startY: yPos + 8,
      head: [['Date', 'Type', 'Duration', 'Steps', 'Cadence', 'Speed (m/s)', 'Asymmetry']],
      body: sessionTableData,
      theme: 'striped',
      headStyles: {
        fillColor: PRIMARY_COLOR,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 9,
      },
      styles: {
        fontSize: 9,
        cellPadding: 3,
      },
    });

    yPos = (doc as any).lastAutoTable.finalY + 5;
    
    // Add note about short recordings
    const shortSessions = sessions.filter(s => s.durationSeconds < 30);
    if (shortSessions.length > 0) {
      doc.setFontSize(8);
      doc.setTextColor(...MUTED_COLOR);
      doc.setFont('helvetica', 'italic');
      doc.text('* Short recording (<30s) - results may have limited accuracy', 15, yPos);
      yPos += 8;
    } else {
      yPos += 5;
    }
  } else {
    yPos += 15;
    doc.setFontSize(10);
    doc.setTextColor(...MUTED_COLOR);
    doc.text('No gait recording sessions available.', 15, yPos);
    yPos += 10;
  }

  // ========== Latest Session Detailed Metrics ==========
  if (sessions.length > 0) {
    const latestSession = sessions[0];
    const m = latestSession.metrics || {};

    // Check if we need a new page
    if (yPos > 200) {
      doc.addPage();
      yPos = 20;
    }

    doc.setTextColor(...TEXT_COLOR);
    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.text('Latest Session Detailed Metrics', 15, yPos);
    doc.line(15, yPos + 3, 195, yPos + 3);
    yPos += 10;

    // Spatiotemporal
    doc.setFontSize(11);
    doc.text('Spatiotemporal Parameters', 15, yPos);
    yPos += 6;

    const spatiotemporalData = [
      ['Walking Speed', m.walkingSpeed?.toFixed(2) || '—', 'm/s', '0.8 – 1.4'],
      ['Cadence', m.cadence?.toFixed(0) || '—', 'steps/min', '100 – 130'],
      ['Step Length', m.stepLength?.toFixed(2) || '—', 'm', '0.5 – 0.8'],
      ['Stride Length', m.strideLength?.toFixed(2) || '—', 'm', '1.0 – 1.6'],
      ['Step Time Variability', m.stepTimeVariability?.toFixed(1) || '—', '%CV', '< 5'],
      ['Stride Length Variability', m.strideLengthVariability?.toFixed(1) || '—', '%CV', '< 3'],
      ['Walking Asymmetry', m.walkingAsymmetry?.toFixed(1) || '—', '%', '< 5'],
      ['Walk Distance', m.walkDistance?.toFixed(0) || '—', 'm', '—'],
    ];

    doc.autoTable({
      startY: yPos,
      head: [['Metric', 'Value', 'Unit', 'Normal Range']],
      body: spatiotemporalData,
      theme: 'grid',
      headStyles: { fillColor: [70, 130, 140], fontSize: 9 },
      styles: { fontSize: 9, cellPadding: 2 },
      columnStyles: { 0: { fontStyle: 'bold' } },
    });

    yPos = (doc as any).lastAutoTable.finalY + 8;

    // Stability
    if (yPos > 240) {
      doc.addPage();
      yPos = 20;
    }

    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text('Stability & Steadiness', 15, yPos);
    yPos += 6;

    const stabilityData = [
      ['Vertical RMS', m.verticalRMS?.toFixed(2) || '—', 'm/s²', '0.1 – 0.5'],
      ['Anteroposterior RMS', m.anteroposteriorRMS?.toFixed(2) || '—', 'm/s²', '0.1 – 0.4'],
      ['Mediolateral RMS', m.mediolateralRMS?.toFixed(2) || '—', 'm/s²', '0.05 – 0.25'],
      ['Harmonic Ratio', m.harmonicRatio?.toFixed(2) || '—', '', '1.5 – 3.0'],
      ['Step Regularity', m.stepRegularity?.toFixed(2) || '—', '', '0.6 – 1.0'],
      ['Stride Regularity', m.strideRegularity?.toFixed(2) || '—', '', '0.7 – 1.0'],
    ];

    doc.autoTable({
      startY: yPos,
      head: [['Metric', 'Value', 'Unit', 'Normal Range']],
      body: stabilityData,
      theme: 'grid',
      headStyles: { fillColor: [100, 140, 150], fontSize: 9 },
      styles: { fontSize: 9, cellPadding: 2 },
      columnStyles: { 0: { fontStyle: 'bold' } },
    });

    yPos = (doc as any).lastAutoTable.finalY + 8;

    // Symmetry & Coordination
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text('Symmetry & Coordination', 15, yPos);
    yPos += 6;

    const symmetryData = [
      ['L-R Timing Asymmetry', m.leftRightTimingAsymmetry?.toFixed(1) || '—', '%', '< 5'],
      ['L-R Length Asymmetry', m.leftRightLengthAsymmetry?.toFixed(1) || '—', '%', '< 5'],
      ['Phase Coordination Index', m.phaseCoordinationIndex?.toFixed(1) || '—', '%', '< 5'],
    ];

    doc.autoTable({
      startY: yPos,
      head: [['Metric', 'Value', 'Unit', 'Normal Range']],
      body: symmetryData,
      theme: 'grid',
      headStyles: { fillColor: [130, 100, 150], fontSize: 9 },
      styles: { fontSize: 9, cellPadding: 2 },
      columnStyles: { 0: { fontStyle: 'bold' } },
    });

    yPos = (doc as any).lastAutoTable.finalY + 8;
  }

  // ========== PAGE 2+: Balance Test & Stair Climbing ==========
  if (balanceTest || stairMetrics) {
    doc.addPage();
    yPos = 20;
  }

  // Balance Test Results
  if (balanceTest) {
    doc.setTextColor(...TEXT_COLOR);
    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.text('Balance Test Results (Romberg Test)', 15, yPos);
    doc.line(15, yPos + 3, 195, yPos + 3);
    yPos += 12;

    // Eyes Open vs Closed comparison
    const balanceData = [
      ['Sway Area', `${balanceTest.eyesOpenResult.swayArea.toFixed(2)} cm²`, `${balanceTest.eyesClosedResult.swayArea.toFixed(2)} cm²`],
      ['Sway Velocity', `${balanceTest.eyesOpenResult.swayVelocity.toFixed(2)} cm/s`, `${balanceTest.eyesClosedResult.swayVelocity.toFixed(2)} cm/s`],
      ['ML RMS', `${balanceTest.eyesOpenResult.mlRMS.toFixed(2)} cm`, `${balanceTest.eyesClosedResult.mlRMS.toFixed(2)} cm`],
      ['AP RMS', `${balanceTest.eyesOpenResult.apRMS.toFixed(2)} cm`, `${balanceTest.eyesClosedResult.apRMS.toFixed(2)} cm`],
      ['Path Length', `${balanceTest.eyesOpenResult.pathLength.toFixed(1)} cm`, `${balanceTest.eyesClosedResult.pathLength.toFixed(1)} cm`],
    ];

    doc.autoTable({
      startY: yPos,
      head: [['Metric', 'Eyes Open', 'Eyes Closed']],
      body: balanceData,
      theme: 'striped',
      headStyles: { fillColor: [100, 80, 140], fontSize: 10 },
      styles: { fontSize: 10, cellPadding: 3 },
      columnStyles: { 0: { fontStyle: 'bold' } },
    });

    yPos = (doc as any).lastAutoTable.finalY + 10;

    // Romberg Ratio
    doc.setFillColor(240, 245, 255);
    doc.roundedRect(15, yPos, 180, 35, 3, 3, 'F');

    doc.setTextColor(...PRIMARY_COLOR);
    doc.setFontSize(24);
    doc.setFont('helvetica', 'bold');
    doc.text(`Romberg Ratio: ${balanceTest.rombergRatio.toFixed(2)}`, 105, yPos + 15, { align: 'center' });

    doc.setFontSize(10);
    doc.setTextColor(...TEXT_COLOR);
    doc.setFont('helvetica', 'normal');
    const interpretation = doc.splitTextToSize(balanceTest.interpretation, 170);
    doc.text(interpretation, 105, yPos + 25, { align: 'center' });

    yPos += 45;
  }

  // Stair Climbing Metrics
  if (stairMetrics && (stairMetrics.ascentEvents.length > 0 || stairMetrics.descentEvents.length > 0)) {
    if (yPos > 200) {
      doc.addPage();
      yPos = 20;
    }

    doc.setTextColor(...TEXT_COLOR);
    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.text('Stair Climbing Analysis', 15, yPos);
    doc.line(15, yPos + 3, 195, yPos + 3);
    yPos += 12;

    const stairData = [
      ['Total Ascent Steps', stairMetrics.totalAscentSteps.toString()],
      ['Ascent Speed', `${stairMetrics.ascentSpeed.toFixed(2)} steps/s`],
      ['Total Descent Steps', stairMetrics.totalDescentSteps.toString()],
      ['Descent Speed', `${stairMetrics.descentSpeed.toFixed(2)} steps/s`],
      ['Ascent Events', stairMetrics.ascentEvents.length.toString()],
      ['Descent Events', stairMetrics.descentEvents.length.toString()],
    ];

    doc.autoTable({
      startY: yPos,
      head: [['Metric', 'Value']],
      body: stairData,
      theme: 'striped',
      headStyles: { fillColor: [80, 120, 100], fontSize: 10 },
      styles: { fontSize: 10, cellPadding: 3 },
      columnStyles: { 0: { fontStyle: 'bold' } },
    });

    yPos = (doc as any).lastAutoTable.finalY + 10;
  }

  // ========== Clinical Notes ==========
  if (yPos > 220) {
    doc.addPage();
    yPos = 20;
  }

  doc.setTextColor(...TEXT_COLOR);
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('Clinical Insights', 15, yPos);
  doc.line(15, yPos + 3, 195, yPos + 3);
  yPos += 12;

  const insights: string[] = [];

  if (sessions.length > 0) {
    const m = sessions[0].metrics || {};
    if (m.walkingAsymmetry !== undefined && m.walkingAsymmetry > 5) {
      insights.push(`• Walking asymmetry of ${m.walkingAsymmetry.toFixed(1)}% detected – consider physical therapy evaluation.`);
    }
    if (m.walkingSpeed !== undefined && m.walkingSpeed < 0.8) {
      insights.push(`• Walking speed below 0.8 m/s may indicate mobility concerns.`);
    }
    if (m.mediolateralRMS !== undefined && m.mediolateralRMS > 0.25) {
      insights.push(`• Elevated mediolateral variability (${m.mediolateralRMS.toFixed(2)} m/s²) – fall risk assessment recommended.`);
    }
    if (m.stepTimeVariability !== undefined && m.stepTimeVariability > 5) {
      insights.push(`• Step time variability of ${m.stepTimeVariability.toFixed(1)}%CV is elevated – may indicate gait instability.`);
    }
  }

  if (balanceTest) {
    if (balanceTest.rombergRatio > 2.5) {
      insights.push(`• Romberg ratio of ${balanceTest.rombergRatio.toFixed(2)} indicates significant vestibular dysfunction.`);
    }
  }

  if (stairMetrics && stairMetrics.ascentSpeed > 0 && stairMetrics.ascentSpeed < 0.8) {
    insights.push(`• Stair ascent speed of ${stairMetrics.ascentSpeed.toFixed(2)} steps/s is below normal – may indicate lower limb weakness.`);
  }

  if (insights.length === 0) {
    insights.push('• All measured parameters are within normal limits.');
    insights.push('• Continue regular monitoring as part of routine care.');
  }

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  insights.forEach(insight => {
    doc.text(insight, 15, yPos);
    yPos += 7;
  });

  // ========== Footer ==========
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFillColor(248, 250, 252);
    doc.rect(0, 275, 210, 22, 'F');

    doc.setFontSize(8);
    doc.setTextColor(...MUTED_COLOR);
    doc.text(
      'This report is for informational purposes only and does not constitute a medical diagnosis.',
      105,
      283,
      { align: 'center' }
    );
    doc.text(
      `Generated by GaitMetrics | Page ${i} of ${pageCount}`,
      105,
      290,
      { align: 'center' }
    );
  }

  // Save PDF
  const fileName = `GaitMetrics_Report_${patient.name.replace(/\s+/g, '_')}_${
    new Date().toISOString().split('T')[0]
  }.pdf`;
  doc.save(fileName);
}
