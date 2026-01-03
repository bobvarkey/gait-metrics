import jsPDF from 'jspdf';
import 'jspdf-autotable';
import { ClinicalGaitAssessment, REFERENCE_RANGES } from '@/types/clinicalGait';

declare module 'jspdf' {
  interface jsPDF {
    autoTable: (options: any) => jsPDF;
  }
}

export function generateClinicalReportPDF(assessment: ClinicalGaitAssessment): void {
  const doc = new jsPDF();
  const { patientDetails, spatiotemporal, variability, symmetry, stability, turning, fatigue, interpretation } = assessment;

  const primaryColor: [number, number, number] = [14, 116, 144];
  const textColor: [number, number, number] = [30, 41, 59];
  const mutedColor: [number, number, number] = [100, 116, 139];
  const warningColor: [number, number, number] = [245, 158, 11];
  const successColor: [number, number, number] = [34, 197, 94];
  const dangerColor: [number, number, number] = [239, 68, 68];

  // Header
  doc.setFillColor(...primaryColor);
  doc.rect(0, 0, 210, 30, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.setFont('helvetica', 'bold');
  doc.text('DIGITAL GAIT ANALYSIS REPORT', 15, 15);

  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text('Smartphone-based, waist-mounted assessment', 15, 22);

  const reportDate = new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(new Date(patientDetails.testDate));
  doc.text(reportDate, 195, 15, { align: 'right' });

  // Section 1: Patient & Test Details
  let yPos = 40;
  doc.setTextColor(...textColor);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('1. Patient & Test Details', 15, yPos);
  doc.setDrawColor(...primaryColor);
  doc.setLineWidth(0.5);
  doc.line(15, yPos + 2, 195, yPos + 2);

  yPos += 10;
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');

  const getPhonePlacementLabel = (placement: string) => {
    switch (placement) {
      case 'front_pocket': return 'Front trouser pocket, near waist';
      case 'belt_case': return 'Belt case';
      case 'waist': return 'Near waist';
      case 'hand': return 'Hand-held';
      default: return placement;
    }
  };

  const patientInfo = [
    ['Patient Name:', patientDetails.patientName],
    ['Age / Sex:', `${patientDetails.age} / ${patientDetails.sex}`],
    ['Height:', `${patientDetails.height} cm`],
    ['Weight:', patientDetails.weight ? `${patientDetails.weight} kg` : 'N/A'],
    ['Device Used:', patientDetails.deviceUsed],
    ['Phone Placement:', getPhonePlacementLabel(patientDetails.phonePlacement)],
    ['Orientation:', patientDetails.orientation === 'unrestricted' ? 'Unrestricted' : 'Fixed'],
    ['Attachment:', patientDetails.attachment === 'passive' ? 'Passive (not fixed)' : 'Fixed'],
    ['Footwear:', patientDetails.footwear],
    ['Assistive Device:', patientDetails.assistiveDevice === 'none' ? 'None' : patientDetails.assistiveDevice],
  ];

  const col1 = patientInfo.slice(0, 5);
  const col2 = patientInfo.slice(5);

  col1.forEach(([label, value], i) => {
    doc.setTextColor(...mutedColor);
    doc.text(label, 15, yPos + i * 5);
    doc.setTextColor(...textColor);
    doc.text(value, 45, yPos + i * 5);
  });

  col2.forEach(([label, value], i) => {
    doc.setTextColor(...mutedColor);
    doc.text(label, 110, yPos + i * 5);
    doc.setTextColor(...textColor);
    doc.text(value, 150, yPos + i * 5);
  });

  // Placement caveat note
  yPos += 28;
  doc.setFontSize(8);
  doc.setTextColor(...mutedColor);
  doc.setFont('helvetica', 'italic');
  doc.text('Note: A belt case is ideal, but a front trouser pocket works well enough for clinical gait metrics if handled properly.', 15, yPos);
  doc.setFont('helvetica', 'normal');

  // Section 2: Primary Spatiotemporal Gait Metrics
  yPos += 28;
  doc.setTextColor(...textColor);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('2. Primary Spatiotemporal Gait Metrics', 15, yPos);
  doc.line(15, yPos + 2, 195, yPos + 2);

  const spatiotemporalData = [
    ['Walking Speed', `${spatiotemporal.walkingSpeed.toFixed(2)} m/s`, '≥ 1.0 m/s', spatiotemporal.walkingSpeed >= 1.0 ? 'Normal' : 'Reduced'],
    ['Cadence', `${spatiotemporal.cadence} steps/min`, '100–120', spatiotemporal.cadence >= 100 ? 'Normal' : 'Low'],
    ['Mean Step Length', `${spatiotemporal.meanStepLength.toFixed(2)} m`, '0.60–0.75', spatiotemporal.meanStepLength >= 0.6 ? 'Normal' : 'Short'],
    ['Stride Length', `${spatiotemporal.strideLength.toFixed(2)} m`, '—', '—'],
    ['Stride Time', `${spatiotemporal.strideTime.toFixed(3)} s`, '—', '—'],
  ];

  if (spatiotemporal.sixMinuteWalkDistance) {
    spatiotemporalData.push(['6-Minute Walk Distance', `${spatiotemporal.sixMinuteWalkDistance} m`, 'Age-adjusted', '—']);
  }

  doc.autoTable({
    startY: yPos + 5,
    head: [['Parameter', 'Value', 'Reference Range*', 'Status']],
    body: spatiotemporalData,
    theme: 'striped',
    headStyles: { fillColor: primaryColor, fontSize: 8, fontStyle: 'bold' },
    styles: { fontSize: 8, cellPadding: 2 },
    columnStyles: { 0: { fontStyle: 'bold' }, 3: { halign: 'center' } },
    didParseCell: (data: any) => {
      if (data.section === 'body' && data.column.index === 3) {
        const status = data.cell.raw?.toLowerCase();
        if (status === 'normal') data.cell.styles.textColor = successColor;
        else if (status === 'reduced' || status === 'low' || status === 'short') data.cell.styles.textColor = warningColor;
      }
    },
  });

  // Section 3: Variability & Rhythm
  yPos = (doc as any).lastAutoTable.finalY + 8;
  doc.setTextColor(...textColor);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('3. Variability & Rhythm', 15, yPos);
  doc.line(15, yPos + 2, 195, yPos + 2);

  const variabilityData = [
    ['Step Time Variability (CV)', `${variability.stepTimeVariabilityCV.toFixed(1)}%`, variability.stepTimeVariabilityCV <= 3.5 ? 'Normal' : 'Increased'],
    ['Step Length Variability (CV)', `${variability.stepLengthVariabilityCV.toFixed(1)}%`, variability.stepLengthVariabilityCV <= 4 ? 'Normal' : 'Increased'],
    ['Cadence Drift', variability.cadenceDrift, variability.cadenceDrift === 'absent' ? '—' : 'Present'],
  ];

  doc.autoTable({
    startY: yPos + 5,
    head: [['Parameter', 'Value', 'Interpretation']],
    body: variabilityData,
    theme: 'striped',
    headStyles: { fillColor: primaryColor, fontSize: 8, fontStyle: 'bold' },
    styles: { fontSize: 8, cellPadding: 2 },
    columnStyles: { 0: { fontStyle: 'bold' } },
    didParseCell: (data: any) => {
      if (data.section === 'body' && data.column.index === 2) {
        const val = data.cell.raw?.toLowerCase();
        if (val === 'normal') data.cell.styles.textColor = successColor;
        else if (val === 'increased' || val === 'present') data.cell.styles.textColor = warningColor;
      }
    },
  });

  // Section 4: Symmetry & Coordination
  yPos = (doc as any).lastAutoTable.finalY + 8;
  doc.setTextColor(...textColor);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('4. Symmetry & Coordination', 15, yPos);
  doc.line(15, yPos + 2, 195, yPos + 2);

  const symmetryData = [
    ['Walking Asymmetry', `${symmetry.walkingAsymmetry.toFixed(1)}%`, '< 5%'],
    ['Left–Right Timing Difference', `${symmetry.leftRightTimingDifference} ms`, 'Minimal'],
    ['Phase Coordination Index', symmetry.phaseCoordinationIndex.toFixed(2), 'Low preferred'],
  ];

  doc.autoTable({
    startY: yPos + 5,
    head: [['Parameter', 'Value', 'Normal']],
    body: symmetryData,
    theme: 'striped',
    headStyles: { fillColor: primaryColor, fontSize: 8, fontStyle: 'bold' },
    styles: { fontSize: 8, cellPadding: 2 },
    columnStyles: { 0: { fontStyle: 'bold' } },
  });

  yPos = (doc as any).lastAutoTable.finalY + 3;
  doc.setFontSize(8);
  doc.setTextColor(...mutedColor);
  const symmInterp = symmetry.symmetryInterpretation.replace(/_/g, ' ');
  doc.text(`Interpretation: ${symmInterp.charAt(0).toUpperCase() + symmInterp.slice(1)}`, 15, yPos);

  // Section 5: Stability & Balance Proxies
  yPos += 8;
  doc.setTextColor(...textColor);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('5. Stability & Balance Proxies', 15, yPos);
  doc.line(15, yPos + 2, 195, yPos + 2);

  const stabilityData = [
    ['Vertical Trunk RMS', stability.verticalTrunkRMS.toFixed(2), stability.verticalInterpretation === 'normal' ? 'Normal' : 'Elevated'],
    ['Mediolateral Sway Index', stability.mediolateralSwayIndex.toFixed(2), stability.swayInterpretation === 'normal' ? 'Normal' : 'Increased'],
    ['Gait Smoothness (Harmonic Ratio)', stability.gaitSmoothness.toFixed(1), stability.smoothnessInterpretation === 'preserved' ? 'Preserved' : 'Reduced'],
  ];

  doc.autoTable({
    startY: yPos + 5,
    head: [['Parameter', 'Value', 'Interpretation']],
    body: stabilityData,
    theme: 'striped',
    headStyles: { fillColor: primaryColor, fontSize: 8, fontStyle: 'bold' },
    styles: { fontSize: 8, cellPadding: 2 },
    columnStyles: { 0: { fontStyle: 'bold' } },
    didParseCell: (data: any) => {
      if (data.section === 'body' && data.column.index === 2) {
        const val = data.cell.raw?.toLowerCase();
        if (val === 'normal' || val === 'preserved') data.cell.styles.textColor = successColor;
        else data.cell.styles.textColor = warningColor;
      }
    },
  });

  // Page 2
  doc.addPage();
  yPos = 20;

  // Section 6: Turning & Transitions
  doc.setTextColor(...textColor);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('6. Turning & Transitions (if assessed)', 15, yPos);
  doc.line(15, yPos + 2, 195, yPos + 2);

  if (turning) {
    const turningData = [
      ['Turn Duration', turning.turnDuration ? `${turning.turnDuration.toFixed(1)} s` : '—'],
      ['Steps per Turn', turning.stepsPerTurn?.toString() || '—'],
      ['Turn Angular Velocity', turning.turnAngularVelocity ? `${turning.turnAngularVelocity} °/s` : '—'],
      ['Gait Initiation Delay', turning.gaitInitiationDelay ? `${turning.gaitInitiationDelay} ms` : '—'],
    ];

    doc.autoTable({
      startY: yPos + 5,
      head: [['Parameter', 'Value']],
      body: turningData,
      theme: 'striped',
      headStyles: { fillColor: primaryColor, fontSize: 8, fontStyle: 'bold' },
      styles: { fontSize: 8, cellPadding: 2 },
      columnStyles: { 0: { fontStyle: 'bold' } },
    });
    yPos = (doc as any).lastAutoTable.finalY + 3;
  } else {
    yPos += 8;
    doc.setFontSize(8);
    doc.setTextColor(...mutedColor);
    doc.text('Not assessed in this session.', 15, yPos);
    yPos += 5;
  }

  // Section 7: Fatigue Effects
  yPos += 5;
  doc.setTextColor(...textColor);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('7. Fatigue Effects (if walk ≥ 2 minutes)', 15, yPos);
  doc.line(15, yPos + 2, 195, yPos + 2);

  if (fatigue) {
    const fatigueData = [
      ['Speed Decline', fatigue.speedDecline ? 'Yes' : 'No'],
      ['Step Length Shortening', fatigue.stepLengthShortening ? 'Yes' : 'No'],
      ['Variability Increase', fatigue.variabilityIncrease ? 'Yes' : 'No'],
    ];

    doc.autoTable({
      startY: yPos + 5,
      head: [['Parameter', 'Finding']],
      body: fatigueData,
      theme: 'striped',
      headStyles: { fillColor: primaryColor, fontSize: 8, fontStyle: 'bold' },
      styles: { fontSize: 8, cellPadding: 2 },
      columnStyles: { 0: { fontStyle: 'bold' } },
      didParseCell: (data: any) => {
        if (data.section === 'body' && data.column.index === 1) {
          if (data.cell.raw === 'Yes') data.cell.styles.textColor = warningColor;
          else data.cell.styles.textColor = successColor;
        }
      },
    });
    yPos = (doc as any).lastAutoTable.finalY + 8;
  } else {
    yPos += 8;
    doc.setFontSize(8);
    doc.setTextColor(...mutedColor);
    doc.text('Not applicable (walk duration < 2 minutes).', 15, yPos);
    yPos += 10;
  }

  // Section 8: Summary Interpretation
  doc.setTextColor(...textColor);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('8. Summary Interpretation (Clinician-Facing)', 15, yPos);
  doc.line(15, yPos + 2, 195, yPos + 2);

  yPos += 10;
  doc.setFontSize(9);

  const patternLabel = interpretation.overallPattern.replace(/_/g, ' ');
  doc.setTextColor(...mutedColor);
  doc.text('Overall Gait Pattern:', 15, yPos);
  doc.setTextColor(...textColor);
  doc.setFont('helvetica', 'bold');
  doc.text(patternLabel.charAt(0).toUpperCase() + patternLabel.slice(1), 60, yPos);

  yPos += 7;
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...mutedColor);
  doc.text('Dominant Abnormal Features:', 15, yPos);
  doc.setTextColor(...textColor);
  const features = interpretation.abnormalFeatures.map(f => f.replace(/_/g, ' ')).join(', ') || 'None';
  doc.text(features, 70, yPos);

  yPos += 7;
  doc.setTextColor(...mutedColor);
  doc.text('Pattern Suggests:', 15, yPos);
  doc.setTextColor(...textColor);
  const suggested = interpretation.suggestedPattern.replace(/_/g, ' ');
  doc.text(suggested.charAt(0).toUpperCase() + suggested.slice(1), 55, yPos);

  yPos += 7;
  doc.setFontSize(8);
  doc.setTextColor(...mutedColor);
  doc.setFont('helvetica', 'italic');
  doc.text('(Pattern recognition is supportive, not diagnostic.)', 15, yPos);

  // Fall Risk Score Box
  yPos += 15;
  const fallRiskScore = interpretation.fallRiskScore;
  const riskColor = fallRiskScore >= 60 ? dangerColor : fallRiskScore >= 40 ? warningColor : fallRiskScore >= 20 ? [245, 158, 11] as [number, number, number] : successColor;

  doc.setFillColor(248, 250, 252);
  doc.roundedRect(15, yPos, 85, 25, 3, 3, 'F');
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(105, yPos, 85, 25, 3, 3, 'F');

  doc.setFontSize(8);
  doc.setTextColor(...mutedColor);
  doc.setFont('helvetica', 'normal');
  doc.text('Fall Risk Score', 57.5, yPos + 8, { align: 'center' });
  doc.setFontSize(16);
  doc.setTextColor(...riskColor);
  doc.setFont('helvetica', 'bold');
  doc.text(`${fallRiskScore}`, 57.5, yPos + 19, { align: 'center' });

  doc.setFontSize(8);
  doc.setTextColor(...mutedColor);
  doc.setFont('helvetica', 'normal');
  doc.text('Frailty Gait Score', 147.5, yPos + 8, { align: 'center' });
  doc.setFontSize(16);
  doc.setTextColor(...textColor);
  doc.setFont('helvetica', 'bold');
  doc.text(`${interpretation.frailtyGaitScore}`, 147.5, yPos + 19, { align: 'center' });

  // Section 10: Limitations
  yPos += 35;
  doc.setTextColor(...textColor);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('10. Limitations & Methodology', 15, yPos);
  doc.line(15, yPos + 2, 195, yPos + 2);

  yPos += 8;
  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...mutedColor);

  const limitations = [
    '• Smartphone-based, waist-mounted inertial assessment',
    '• No direct ground reaction force measurement',
    '• Balance metrics are surrogate markers',
    '• Accuracy depends on correct phone placement and height entry',
    '• Not a substitute for laboratory gait analysis when indicated',
  ];

  limitations.forEach((limit, i) => {
    doc.text(limit, 15, yPos + i * 5);
  });

  // Clinical Disclaimer
  yPos += 35;
  doc.setFillColor(240, 249, 255);
  doc.roundedRect(15, yPos, 180, 20, 3, 3, 'F');
  doc.setFontSize(8);
  doc.setTextColor(...textColor);
  doc.setFont('helvetica', 'bold');
  doc.text('Clinical Disclaimer', 105, yPos + 6, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...mutedColor);
  const disclaimer = 'This assessment provides quantitative gait metrics for clinical support and longitudinal monitoring.';
  const disclaimer2 = 'It does not establish a diagnosis and should be interpreted in conjunction with clinical examination.';
  doc.text(disclaimer, 105, yPos + 12, { align: 'center' });
  doc.text(disclaimer2, 105, yPos + 17, { align: 'center' });

  // Footer
  doc.setFillColor(248, 250, 252);
  doc.rect(0, 275, 210, 22, 'F');
  doc.setFontSize(7);
  doc.setTextColor(...mutedColor);
  doc.text(`Generated by GaitMetrics Clinical Gait Analysis | ${new Date().toLocaleString()}`, 105, 285, { align: 'center' });

  // Save
  const fileName = `ClinicalGaitReport_${patientDetails.patientName.replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.pdf`;
  doc.save(fileName);
}
